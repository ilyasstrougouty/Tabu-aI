"""Run the TabuTune API and the built web app together on localhost."""
import os
from pathlib import Path
import site
import sys

ROOT = Path(__file__).resolve().parent
if sys.prefix == sys.base_prefix and (ROOT / '.pydeps').exists():
    site.addsitedir(str(ROOT / '.pydeps'))

if __name__ == '__main__':
    import uvicorn
    from server import app
    port = int(os.getenv("PORT", "8096"))
    if "--open" in sys.argv:
        import threading
        import time
        import webbrowser
        from urllib.request import urlopen

        def open_when_ready():
            url = f"http://127.0.0.1:{port}"
            for _ in range(80):
                try:
                    with urlopen(url + "/api/bootstrap", timeout=1):
                        webbrowser.open(url)
                    return
                except OSError:
                    time.sleep(0.25)

        threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=port)
