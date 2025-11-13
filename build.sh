#!/bin/bash
set -e

echo "🔨 Compiling ESCROW contract..."
cd escrow
aztec-nargo compile
aztec-postprocess-contract
mkdir -p ../app/artifacts/escrow
aztec codegen target --outdir ../app/artifacts/escrow
cd ..

echo "🔨 Compiling TOKEN contract..."
cd token
aztec-nargo compile
aztec-postprocess-contract
mkdir -p ../app/artifacts/token
aztec codegen target --outdir ../app/artifacts/token
cd ..

echo "✅ TypeScript bindings generated!"
echo "📁 Output in app/artifacts/[escrow,token]"
echo "✅ Build complete!"
