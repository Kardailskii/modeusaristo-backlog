"""Blueprint and the shared Scout / agents API, served from the same origin."""

from pathlib import Path
from fastapi.responses import HTMLResponse, RedirectResponse

ASSETS = Path(__file__).with_name("blueprint")


def page():
    def read(name):
        return (ASSETS / name).read_text(encoding="utf-8")

    return (
        read("index.html")
        .replace("/*STYLE*/", read("style.css"))
        .replace("/*DEMO*/", read("demo.json").replace("<", "\\u003c"))
        .replace(
            "/*SCRIPT*/",
            "\n".join(
                read(f) for f in ("map.js", "inspector.js", "research.js", "workspace.js", "events.js")
            ),
        )
    )


if __name__ == "__main__":
    Path("Blueprint.html").write_text(page(), encoding="utf-8")
else:
    from Boyscout.server import app

    @app.get("/blueprint", include_in_schema=False)
    def blueprint():
        return HTMLResponse(page(), headers={"Cache-Control": "no-store"})

    @app.get("/blueprint/", include_in_schema=False)
    def blueprint_redirect():
        return RedirectResponse("/blueprint")
