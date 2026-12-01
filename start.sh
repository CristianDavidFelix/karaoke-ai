#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="$HOME/.karaoke-ai"
LOG_DIR="$DATA_DIR/logs"
mkdir -p "$LOG_DIR"

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo ""
echo -e "${CYAN}  🎤 KaraokeAI - AI-Powered Karaoke System${NC}"
echo ""

# First-time setup
# npm workspaces install everything into the root node_modules
if [ ! -d "$SCRIPT_DIR/node_modules" ]; then
  echo -e "${YELLOW}Running first-time setup...${NC}"
  node "$SCRIPT_DIR/scripts/setup.js"
fi

cleanup() {
  echo ""
  echo "Shutting down KaraokeAI..."
  kill $AI_PID $BACKEND_PID $FRONTEND_PID 2>/dev/null || true
  exit 0
}
trap cleanup INT TERM

# Use the virtualenv from scripts/setup.js; older installs used the system Python
PYTHON=python3
[ -x "$SCRIPT_DIR/ai-services/.venv/bin/python" ] && PYTHON="$SCRIPT_DIR/ai-services/.venv/bin/python"

# Start AI service
echo -e "${GREEN}[1/3]${NC} Starting AI microservices..."
cd "$SCRIPT_DIR/ai-services"
LIBRARY_DIR="$DATA_DIR/library" \
MODELS_DIR="$DATA_DIR/models" \
TEMP_DIR="$DATA_DIR/temp" \
AI_SERVICE_PORT=8765 \
"$PYTHON" main.py >> "$LOG_DIR/ai-service.log" 2>&1 &
AI_PID=$!
echo "      AI service PID: $AI_PID"

# Start backend
echo -e "${GREEN}[2/3]${NC} Starting backend server..."
cd "$SCRIPT_DIR/backend"
BACKEND_PORT=3001 \
AI_SERVICE_URL=http://127.0.0.1:8765 \
LIBRARY_DIR="$DATA_DIR/library" \
DB_DIR="$DATA_DIR" \
npm run dev >> "$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!
echo "      Backend PID: $BACKEND_PID"

# Wait for backend
echo "      Waiting for backend..."
for i in $(seq 1 30); do
  if curl -sf http://localhost:3001/api/health >/dev/null 2>&1; then
    echo -e "      ${GREEN}✔ Backend ready${NC}"
    break
  fi
  sleep 1
done

# Start frontend dev server
echo -e "${GREEN}[3/3]${NC} Starting frontend..."
cd "$SCRIPT_DIR/frontend"
npm run dev >> "$LOG_DIR/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo "      Frontend PID: $FRONTEND_PID"

sleep 2

echo ""
echo -e "${GREEN}✅ KaraokeAI is running!${NC}"
echo ""
echo "  Frontend:   http://localhost:5173"
echo "  Backend:    http://localhost:3001"
echo "  AI Service: http://localhost:8765"
echo ""
echo "  Press Ctrl+C to stop all services."
echo ""

wait $FRONTEND_PID
