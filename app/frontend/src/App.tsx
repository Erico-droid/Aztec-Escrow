import { useState, useRef, useEffect } from "react";
import { handleCommand } from "./terminal/commandHandler";
import { deployContracts } from "./contracts/deploy"; // your deploy helper
import "./App.css";

export default function App() {
  // Visual terminal state and handlers
  const [lines, setLines] = useState<string[]>([
    "Aztec Escrow Terminal v1.0",
    "Type 'help' to see available commands.",
  ]);
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll terminal
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines]);

  // --------------------------
  // Deploy contracts on first load
  // --------------------------
  useEffect(() => {
    (async () => {
      try {
        const storedContracts = localStorage.getItem("deployed_contracts");
        if (!storedContracts) {
          setLines((prev) => [...prev, "🚀 Deploying contracts..."]);
          const deployed = await deployContracts();
          setLines((prev) => [
            ...prev,
            `✅ Contracts deployed!`,
            `Escrow: ${deployed.escrow}`,
            `Token: ${deployed.token}`,
          ]);
        } else {
          const deployed = JSON.parse(storedContracts);
          setLines((prev) => [
            ...prev,
            `✅ Contracts already deployed:`,
            `Escrow: ${deployed.escrow}`,
            `Token: ${deployed.token}`,
          ]);
        }
      } catch (err) {
        setLines((prev) => [
          ...prev,
          `❌ Error deploying contracts: ${(err as any).message}`,
        ]);
      }
    })();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;

    const command = input;
    setInput("");

    // If active Wallet
    let activeWallet = localStorage.getItem('activeWallet');
    if (activeWallet) {
      activeWallet = activeWallet.slice(0, 8)
      // Show command
      setLines((prev) => [...prev, `>-> (${activeWallet}) ${command}`]);
    } else {
      activeWallet = null
      // Show command
      setLines((prev) => [...prev, `>-> ${command}`]);
    }

    // Process command
    const outputLines = await handleCommand(command);
    if (outputLines.length > 0) {
      setLines((prev) => [...prev, ...outputLines]);
    }
  }

  return (
    <div className="container">
      <div className="terminal">
        {lines.map((line, i) => (
          <div key={i} className="line">
            {line}
          </div>
        ))}
        <div ref={bottomRef} />

        <form onSubmit={onSubmit}>
          <span className="prompt">{`>-> `}</span>
          <input
            title="cmd-input"
            className="input"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </form>
      </div>
    </div>
  );
}