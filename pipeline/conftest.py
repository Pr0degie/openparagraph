import sys
from pathlib import Path

# Allow `from src.xxx` imports in tests
sys.path.insert(0, str(Path(__file__).parent))
