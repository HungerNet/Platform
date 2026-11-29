from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.admin_projects import (
    create_project,
    create_taxonomy,
    delete_project,
    delete_taxonomy,
    get_site_order,
    list_admin_projects,
    list_project_sites,
    set_site_order,
    update_project,
)
from app.api.v1.endpoints.projects import get_project, list_projects
from app.core.config import PROJECT_SITES
from app.db.models import User
from app.schemas.project import (
    ProjectLinks,
    ProjectOrderRequest,
    ProjectWriteRequest,
    TaxonomyWriteRequest,
)


def test_project_supported_sites_come_from_application_registry() -> None:
    assert set(PROJECT_SITES) == {"hungernet", "ifamished"}


@pytest.mark.asyncio
async def test_project_lifecycle_publication_and_site_specific_order(db) -> None:
    actor = User(username="curator", display_name="Curator", is_superuser=True)
    db.add(actor)
    await db.flush()
    assert {site.id for site in await list_project_sites()} == {"hungernet", "ifamished"}

    python = await create_taxonomy("tags", TaxonomyWriteRequest(name="Python"), actor, db)
    library = await create_taxonomy("tags", TaxonomyWriteRequest(name="Library"), actor, db)
    creator = await create_taxonomy("creators", TaxonomyWriteRequest(name="iFamished"), actor, db)
    new_status = await create_taxonomy("statuses", TaxonomyWriteRequest(name="NEW"), actor, db)
    with pytest.raises(HTTPException) as duplicate:
        await create_taxonomy("tags", TaxonomyWriteRequest(name="python"), actor, db)
    assert duplicate.value.status_code == 409

    first = await create_project(
        ProjectWriteRequest(
            title="HungerLib",
            description="A Python library.",
            tag_ids=[library.id, python.id],
            bullets=["Fast", "  ", "Typed"],
            links=ProjectLinks(github="https://github.com/x/hungerlib", website=""),
            creator_id=creator.id,
            status_id=new_status.id,
            sites=["hungernet", "ifamished"],
        ),
        actor,
        db,
    )
    assert first.slug == "hungerlib"
    assert [tag.name for tag in first.tags] == ["Library", "Python"]
    assert first.bullets == ["Fast", "Typed"]
    second = await create_project(
        ProjectWriteRequest(
            title="HungerLib", description="Same title, unique slug", sites=["hungernet"]
        ),
        actor,
        db,
    )
    assert second.slug == "hungerlib-2"

    public = await list_projects("hungernet", db)
    assert [item.id for item in public] == [first.id, second.id]
    assert public[0].links == {"github": "https://github.com/x/hungerlib"}
    assert public[0].creator == "iFamished" and public[0].status == "NEW"
    assert [item.id for item in await list_projects("ifamished", db)] == [first.id]

    await set_site_order(
        "hungernet", ProjectOrderRequest(project_ids=[second.id, first.id]), actor, db
    )
    assert [item.id for item in await list_projects("hungernet", db)] == [second.id, first.id]
    assert [item.id for item in await get_site_order("ifamished", db)] == [first.id]
    with pytest.raises(HTTPException) as bad_order:
        await set_site_order("hungernet", ProjectOrderRequest(project_ids=[first.id]), actor, db)
    assert bad_order.value.status_code == 409

    # Unpublishing from a site removes it there only; tags reorder; shared data stays shared.
    updated = await update_project(
        first.id,
        ProjectWriteRequest(
            title="HungerLib",
            description="Updated once, shown everywhere.",
            tag_ids=[python.id],
            sites=["ifamished"],
        ),
        actor,
        db,
    )
    assert [pub.site for pub in updated.publications] == ["ifamished"]
    assert [item.id for item in await list_projects("hungernet", db)] == [second.id]
    assert (
        await get_project("hungerlib", "ifamished", db)
    ).description == "Updated once, shown everywhere."
    with pytest.raises(HTTPException):
        await get_project("hungerlib", "hungernet", db)

    with pytest.raises(HTTPException) as unknown_site:
        await list_projects("hungersmp", db)
    assert unknown_site.value.status_code == 404
    with pytest.raises(HTTPException):
        await create_project(
            ProjectWriteRequest(title="X", description="Y", sites=["optifineforfabric"]), actor, db
        )

    await delete_taxonomy("tags", python.id, actor, db)
    db.expire_all()
    await db.refresh(actor)
    assert (await list_projects("ifamished", db))[0].tags == []

    await delete_project(second.id, actor, db)
    assert [project.id for project in await list_admin_projects(db)] == [first.id]


def test_links_are_validated_and_closed() -> None:
    with pytest.raises(ValueError):
        ProjectLinks(github="javascript:alert(1)")
    assert "npm" not in ProjectLinks.model_fields
