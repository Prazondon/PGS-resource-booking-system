"""Resource categories. Equipment always needs administrator approval."""

CATEGORIES = {
    "classroom": {"label": "Classroom", "icon": "🏫", "requires_approval": False,
                  "description": "Lecture rooms and labs"},
    "hall": {"label": "Hall", "icon": "🏛️", "requires_approval": False,
             "description": "Seminar halls, auditoriums, meeting rooms"},
    "equipment": {"label": "Equipment", "icon": "🎥", "requires_approval": True,
                  "description": "Projectors, cameras, speakers and more"},
}


def approval_needed(res) -> bool:
    """True if a booking for this resource must be approved by an administrator."""
    return bool(CATEGORIES.get(res.category, {}).get("requires_approval")) or bool(res.requires_approval)