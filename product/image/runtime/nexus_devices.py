"""Explicit household enrollment, independent of the core's automatic discovery."""
import hashlib
import json
import os

DOMAINS = {"light", "switch", "fan", "climate", "cover", "sensor", "binary_sensor", "media_player", "scene"}


def key(entity):
    # Scope approval to one device AND one integration: approving LG must not
    # also enable Cast/DLNA or other TVs on a shared Cast config entry.
    identity = [entity.get("config_entry_id"), "device" if entity.get("device_id") else "entity",
                entity.get("device_id") or entity.get("id") or entity["entity_id"]]
    return hashlib.sha256(json.dumps(identity).encode()).hexdigest()


def approvals(backend):
    try:
        value = json.loads((backend.STATE / "devices.json").read_text())
        items = value.get("approved", [])
        return {item for item in items if isinstance(item, str) and len(item) == 64}
    except (OSError, ValueError, AttributeError, TypeError):
        return set()


def approve(backend, candidate):
    selected = approvals(backend)
    selected.add(candidate)
    backend.STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = backend.STATE / "devices.tmp"
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump({"version": 1, "approved": sorted(selected)}, stream)
    os.replace(path, backend.STATE / "devices.json")


def visible(entity):
    return (entity["entity_id"].split(".")[0] in DOMAINS
            and not any(entity.get(k) for k in ("disabled_by", "hidden_by", "entity_category")))


def filter_snapshot(backend, states, entities, devices):
    selected = approvals(backend)
    entities = [e for e in entities if visible(e) and key(e) in selected]
    ids = {e["entity_id"] for e in entities}
    device_ids = {e.get("device_id") for e in entities}
    return ([s for s in states if s["entity_id"] in ids], entities,
            [d for d in devices if d["id"] in device_ids])


def require_approved(backend, state, entity_id):
    entities = backend.ws(state, [{"type": "config/entity_registry/list"}])[0]
    entity = next((e for e in entities if e["entity_id"] == entity_id), None)
    if not entity or not visible(entity) or key(entity) not in approvals(backend):
        raise backend.Failure("deviceNotAdded", 403)


def inventory(backend, state):
    entities, devices, states, entries = backend.ws(state, [
        {"type": "config/entity_registry/list"}, {"type": "config/device_registry/list"},
        {"type": "get_states"}, {"type": "config_entries/get"}])
    state_map = {s["entity_id"]: s for s in states}
    device_map = {d["id"]: d for d in devices}
    entry_map = {e["entry_id"]: e for e in entries}
    selected = approvals(backend)
    groups = {}
    for entity in entities:
        if not visible(entity):
            continue
        candidate = key(entity)
        device = device_map.get(entity.get("device_id"), {})
        entry = entry_map.get(entity.get("config_entry_id"), {})
        current = state_map.get(entity["entity_id"], {})
        group = groups.setdefault(candidate, {
            "candidate_id": candidate, "entry_id": entity.get("config_entry_id"),
            "handler": entry.get("domain") or entity.get("platform", ""),
            "name": str(device.get("name_by_user") or device.get("name")
                        or current.get("attributes", {}).get("friendly_name") or entity["entity_id"])[:200],
            "approved": candidate in selected, "ready": False,
            "state": entry.get("state", "loaded" if not entity.get("config_entry_id") else "not_loaded"),
        })
        group["ready"] |= (group["state"] == "loaded" and bool(current)
                           and current.get("state") not in ("unavailable", "unknown"))
    return list(groups.values())
