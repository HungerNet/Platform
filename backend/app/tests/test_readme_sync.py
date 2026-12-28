"""Showing a text from GitHub, Modrinth or PyPI as a project's page."""

from __future__ import annotations

import base64
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update

from app.db.models import Project, ProjectMember, ProjectReport
from app.services import readme_sync
from app.services.readme_markdown import MAX_BODY, to_page
from app.services.release_import import ImportFailed
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
REPO = "https://github.com/HungerNet/HungerLib"
PAGE = f"{REPO}/blob/main/README.md"


def _page(text: str) -> str:
    return to_page(text, page=PAGE, path="README.md")


async def _project(db, owner, slug: str = "hungerlib", **values) -> Project:
    defaults = {"title": "HungerLib", "description": "A library.", "github_url": REPO}
    project = Project(slug=slug, **(defaults | {"state": "published", "body": "Mine"} | values))
    project.members = [ProjectMember(user_id=owner.id, role="owner")]
    db.add(project)
    await db.commit()
    return project


class GitHub:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.text, self.error, self.asked = "# Hello", "", []
        monkeypatch.setattr(readme_sync, "fetch", self.fetch)

    async def fetch(self, source: str, target: str) -> str:
        self.asked.append(f"{source}:{target}")
        if self.error:
            raise ImportFailed(self.error)
        return self.text


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch) -> GitHub:
    return GitHub(monkeypatch)


async def _row(db, project: Project) -> Project:
    return await db.get(Project, project.id, populate_existing=True)


async def _checked(db, project: Project, ago: timedelta) -> None:
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(readme_checked_at=datetime.now(UTC) - ago, updated_at=Project.updated_at)
        .execution_options(synchronize_session=False)
    )
    await db.commit()


# The text ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("[Guide](docs/guide.md)", f"[Guide]({REPO}/blob/main/docs/guide.md)"),
        ("[`x`](/a.md 'Title')", f"[`x`]({REPO}/blob/main/a.md)"),
        ("[Issues](../../issues)", f"[Issues]({REPO}/issues)"),
        ("[Up](#install)", f"[Up]({PAGE}#install)"),
        ("![Logo](art/logo.png)", f"![Logo]({REPO}/raw/main/art/logo.png)"),
        (
            "[![CI](https://x.test/b.svg)][ci]\n\n[ci]: https://x.test/ci",
            "[![CI](https://x.test/b.svg)](https://x.test/ci)",
        ),
        (
            '<p align="center">\n  <a href="https://x.test"><img src="a b.png" alt="A"></a>\n</p>',
            f"[![A]({REPO}/raw/main/a%20b.png)](https://x.test)",
        ),
        ('<h1 align="center">\n  Hunger<br>Lib\n</h1>', "# Hunger Lib"),
        ("<ul><li>One</li><li><b>Two</b></li></ul>", "- One\n\n- **Two**"),
        ("a <!-- hidden\n\n# no --> b", "a\n\n b"),
        ("Title\n===\n\nPart\n---\ntext", "# Title\n\n## Part\ntext"),
        ("Two\nlines\n===\ntext", "# Two lines\ntext"),
        ("- one\n  more\n- two", "- one more\n- two"),
        ("> [!NOTE]\n> Careful", "> **Note:**\n> Careful"),
        ("Use <version> &amp; `<b>&amp;</b>`", "Use <version> & `<b>&amp;</b>`"),
        ("```html\n<!-- a --><b>[x](y)</b>\n```", "```html\n<!-- a --><b>[x](y)</b>\n```"),
        ("~~~js\n```\n~~~", "````js\n```\n````"),
        ("[bad](javascript:alert(1)) [no ref] [x]", "bad [no ref] [x]"),
        ("<https://x.test/a>", "[https://x.test/a](https://x.test/a)"),
        ("| A | B |\n|---|---|\n| [x](y) | 1 |", None),
    ],
)
def test_a_readme_becomes_a_page(source: str, expected: str | None) -> None:
    if expected is None:
        expected = f"| A | B |\n|---|---|\n| [x]({REPO}/blob/main/y) | 1 |"
    assert _page(source) == expected


def test_a_readme_in_a_folder_has_its_own_addresses() -> None:
    page = to_page(
        "[a](b.md) [c](/d.md)", page=f"{REPO}/blob/dev/docs/README.md", path="docs/README.md"
    )
    assert page == f"[a]({REPO}/blob/dev/docs/b.md) [c]({REPO}/blob/dev/d.md)"


def test_long_readmes_end_with_a_link() -> None:
    page = _page("```\n" + "code line\n" * 10_000 + "```\n")
    assert len(page) <= MAX_BODY
    assert page.endswith(f"code line\n```\n\n[Read the rest on GitHub]({PAGE})")


@pytest.mark.parametrize(
    "piece",
    [
        "<!--",
        "[",
        "![",
        "<a ",
        "<h1>",
        "`",
        "[a](",
        "[a]:",
        " ",
        "(",
        "<summary>",
        "\n- a\n  b",
        "[![a](b)",
        "\x000\x00",
        "<a href='",
        "&#",
        "* ",
        "\n`" + "```",
        "- ",
    ],
)
def test_no_readme_takes_long(piece: str) -> None:
    started = time.process_time()
    assert len(_page(piece * (250_000 // len(piece)))) <= MAX_BODY
    assert time.process_time() - started < 5


# Asking GitHub -------------------------------------------------------------------------------


async def _read(answer: httpx.Response) -> str:
    def respond(request: httpx.Request) -> httpx.Response:
        if request.url.host == "raw.githubusercontent.com":
            return httpx.Response(404)
        assert request.url.path == "/repos/HungerNet/HungerLib/readme"
        return answer

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        return await readme_sync.from_github(client, "HungerNet/HungerLib")


def _answer(text: str = "# Hi", **more) -> httpx.Response:
    data = {
        "path": "README.md",
        "html_url": PAGE,
        "download_url": "https://raw.githubusercontent.com/HungerNet/HungerLib/main/README.md",
        "encoding": "base64",
        "content": base64.encodebytes(text.encode()).decode(),
    }
    return httpx.Response(200, json=data | more)


@pytest.mark.asyncio
async def test_reading_github() -> None:
    assert await _read(_answer("# Hé\r\n\r\n[a](b)")) == f"# Hé\n\n[a]({REPO}/blob/main/b)"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (httpx.Response(404), "no public repository with a README"),
        (httpx.Response(403), "limiting"),
        (httpx.Response(200, json=[]), "unexpected"),
        (_answer("  "), "empty"),
        (_answer(path="README.rst"), "Markdown"),
        (_answer(encoding="none", content=""), "too large"),
        (_answer(download_url="https://raw.githubusercontent.com/a?token=x"), "no public"),
    ],
)
async def test_a_readme_that_cannot_be_used_says_why(answer, message: str) -> None:
    with pytest.raises(ImportFailed, match=message):
        await _read(answer)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("source", "data", "expected"),
    [
        (
            "modrinth",
            {"slug": "lib", "body": "[a](b) [c](#d)"},
            "a [c](https://modrinth.com/project/lib#d)",
        ),
        (
            "modrinth",
            {"body": '<iframe width="1" src="https://www.youtube.com/embed/x"></iframe>'},
            "[Watch the video](https://www.youtube.com/embed/x)",
        ),
        ("modrinth", {"body": ""}, ImportFailed("no description")),
        ("modrinth", {}, ImportFailed("unexpected")),
        ("modrinth", None, ImportFailed("no public project")),
        (
            "pypi",
            {
                "info": {
                    "description": "# Hi\n![x](y.png)",
                    "description_content_type": "text/markdown; charset=UTF-8",
                }
            },
            "# Hi\nx",
        ),
        (
            "pypi",
            {"info": {"description": "Hi\n==", "description_content_type": None}},
            ImportFailed("Markdown"),
        ),
        ("pypi", {"info": {"description": None}}, ImportFailed("no description")),
        ("pypi", None, ImportFailed("no public project")),
    ],
)
async def test_reading_modrinth_and_pypi(monkeypatch, source, data, expected) -> None:
    paths = {"modrinth": "/v2/project/lib", "pypi": "/pypi/lib/json"}

    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == paths[source] and "authorization" not in request.headers
        return httpx.Response(404) if data is None else httpx.Response(200, json=data)

    real = httpx.AsyncClient
    monkeypatch.setattr(
        readme_sync.httpx,
        "AsyncClient",
        lambda **options: real(transport=httpx.MockTransport(respond), **options),
    )
    if isinstance(expected, ImportFailed):
        with pytest.raises(ImportFailed, match=str(expected)):
            await readme_sync.fetch(source, "lib")
    else:
        assert await readme_sync.fetch(source, "lib") == expected


@pytest.mark.asyncio
async def test_a_used_up_github_limit_does_not_stop_it() -> None:
    raw = httpx.Response(200, text="# Hi\n[a](b)")

    def respond(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.github.com":
            return httpx.Response(403)
        assert str(request.url) == "https://raw.githubusercontent.com/a/b/HEAD/README.md"
        assert "authorization" not in request.headers
        return raw

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        page = await readme_sync.from_github(client, "a/b")
        assert page == "# Hi\n[a](https://github.com/a/b/blob/HEAD/b)"
        raw = httpx.Response(404)
        with pytest.raises(ImportFailed, match="limiting"):
            await readme_sync.from_github(client, "a/b")


# Syncing -------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_page_follows_the_readme(client, db, sessions, github) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}"
    before = (await client.get(f"{url}/edit")).json()
    assert before["readme"] == {
        "source": None,
        "available": ["github"],
        "checked_at": None,
        "error": None,
    }
    assert (await client.post(f"{url}/readme/sync")).status_code == 409

    on = (await client.put(f"{url}/readme", json={"source": "github"})).json()
    assert (
        on["body"] == "# Hello"
        and on["readme"]["source"] == "github"
        and on["readme"]["checked_at"]
    )
    assert github.asked == ["github:HungerNet/HungerLib"]

    # An older form can't put the old text back; the rest is saved.
    form = {"title": "New", "description": "A library.", "body": "Mine", "links": {"github": REPO}}
    saved = (await client.put(url, json=form)).json()
    assert (saved["title"], saved["body"]) == ("New", "# Hello")

    # Once a day. The project only looks edited when the text is new.
    updated_at = (await _row(db, project)).updated_at
    await _checked(db, project, timedelta(hours=23))
    assert await readme_sync.run_due(sessions) == 0
    await _checked(db, project, timedelta(hours=25))
    assert await readme_sync.run_due(sessions) == 1
    assert (await _row(db, project)).updated_at == updated_at
    github.text = "# Newer"
    await _checked(db, project, timedelta(hours=25))
    assert await readme_sync.run_due(sessions) == 1
    row = await _row(db, project)
    assert row.body == "# Newer" and row.updated_at > updated_at

    github.text = "# Now"
    assert (await client.post(f"{url}/readme/sync")).json()["body"] == "# Now"

    # Stopping keeps the text, to go on writing.
    off = (await client.put(f"{url}/readme", json={"source": None})).json()
    assert off["body"] == "# Now" and off["readme"]["source"] is None
    assert (await client.put(url, json=form)).json()["body"] == "Mine"


@pytest.mark.asyncio
async def test_a_failed_sync_keeps_the_page_and_tries_again_soon(
    client, db, sessions, github
) -> None:
    owner = await make_user(db, "owner")
    project = await _project(db, owner)
    await sign_in(client, db, owner)
    github.error = "GitHub is limiting requests right now."
    url = f"{API}/projects/{project.id}/readme"
    failed = (await client.put(url, json={"source": "github"})).json()
    assert failed["body"] == "Mine" and failed["readme"]["error"] == github.error
    github.error = ""
    assert await readme_sync.run_due(sessions) == 0
    await _checked(db, project, timedelta(hours=2))
    assert await readme_sync.run_due(sessions) == 1
    row = await _row(db, project)
    assert row.body == "# Hello" and row.readme_error is None


@pytest.mark.asyncio
async def test_syncing_follows_the_link(client, db, sessions, github) -> None:
    owner = await make_user(db, "owner")
    project = await _project(
        db, owner, readme_source="github", readme_checked_at=datetime.now(UTC), readme_error="Old"
    )
    archived = await _project(db, owner, "archived", readme_source="github", state="archived")
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}"
    form = {"title": "T", "description": "D", "links": {"github": "https://github.com/a/b"}}
    assert (await client.put(url, json=form)).json()["readme"]["error"] is None
    assert await readme_sync.run_due(sessions) == 1 and github.asked == ["github:a/b"]
    assert (await _row(db, archived)).body == "Mine"

    saved = (await client.put(url, json=form | {"links": {}})).json()
    assert saved["body"] == "# Hello"
    assert saved["readme"] == {
        "source": None,
        "available": [],
        "checked_at": None,
        "error": None,
    }
    assert (await client.put(f"{url}/readme", json={"source": "github"})).status_code == 422


@pytest.mark.asyncio
async def test_only_editors_sync(client, db, github) -> None:
    owner, stranger = await make_user(db, "owner"), await make_user(db, "stranger")
    project = await _project(db, owner)
    await sign_in(client, db, stranger)
    url = f"{API}/projects/{project.id}/readme"
    assert (await client.put(url, json={"source": "github"})).status_code == 403
    assert (await client.post(f"{url}/sync")).status_code == 403
    assert github.asked == []


@pytest.mark.asyncio
@pytest.mark.parametrize(("nodes", "reports"), [((), 1), (("projects.official",), 0)])
async def test_moderators_hear_about_new_sites(db, sessions, github, nodes, reports) -> None:
    owner = await make_user(db, "owner", *nodes)
    await _project(db, owner, listing="official", readme_source="github")
    github.text = "[Get it](https://elsewhere.test/x)"
    assert await readme_sync.run_due(sessions) == 1
    found = (await db.scalars(select(ProjectReport))).all()
    assert len(found) == reports
    assert all("elsewhere.test" in report.details for report in found)


@pytest.mark.asyncio
async def test_the_source_can_be_switched(client, db, sessions, github) -> None:
    owner = await make_user(db, "owner")
    links = {
        "modrinth_url": "https://modrinth.com/mod/lib",
        "pypi_url": "https://pypi.org/project/hunger.lib/",
    }
    project = await _project(db, owner, readme_source="github", **links)
    await sign_in(client, db, owner)
    url = f"{API}/projects/{project.id}"
    state = (await client.get(f"{url}/edit")).json()["readme"]
    assert state["available"] == ["github", "modrinth", "pypi"]
    for source in ("modrinth", "pypi"):
        switched = (await client.put(f"{url}/readme", json={"source": source})).json()
        assert switched["readme"]["source"] == source
    assert github.asked == ["modrinth:lib", "pypi:hunger.lib"]
    assert (await client.put(f"{url}/readme", json={"source": "gitlab"})).status_code == 422

    # Only the link it reads from matters.
    form = {"title": "T", "description": "D", "links": {"pypi": links["pypi_url"]}}
    saved = (await client.put(url, json=form)).json()["readme"]
    assert saved["source"] == "pypi" and saved["checked_at"]
