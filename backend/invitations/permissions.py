from rest_framework.permissions import BasePermission, IsAdminUser, SAFE_METHODS


class IsAuthenticatedOrGuestDetail(BasePermission):
    """
    Allow unauthenticated access to safe methods on detail routes (retrieve, check_in).
    All other actions require authentication.
    """
    def has_permission(self, request, view):
        # Detail-level GET (retrieve) and check_in are open to guests
        if view.action in ('retrieve', 'check_in'):
            return True
        return bool(request.user and request.user.is_authenticated)


class EventRolePermission(BasePermission):
    """Event actions by role: ushers may only view, co-hosts and planners run the
    event, and only the owner deletes it. Team actions check roles themselves."""

    VIEW_ACTIONS = frozenset({'retrieve', 'members', 'member_detail', 'gate_token'})
    OWNER_ACTIONS = frozenset({'destroy'})

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        from . import access  # avoids a circular import through models

        if view.action in self.OWNER_ACTIONS:
            return access.is_owner(obj, request.user)
        if view.action in self.VIEW_ACTIONS:
            return access.can_view(obj, request.user)
        return access.can_manage(obj, request.user)
