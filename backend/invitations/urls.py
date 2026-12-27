from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import InvitationViewSet, EventViewSet
from . import billing
from . import members
from . import messaging_views

router = DefaultRouter()
router.register(r'invitations', InvitationViewSet, basename='invitation')
router.register(r'events', EventViewSet, basename='event')

urlpatterns = [
    path('plans/', billing.list_plans),
    path('payments/', billing.list_payments),
    path('payments/verify/', billing.verify_payment),
    path('payments/paystack/webhook/', billing.paystack_webhook),
    path('messaging/channels/', messaging_views.channels),
    path('messaging/termii/webhook/', messaging_views.termii_webhook),
    path('messaging/meta/webhook/', messaging_views.meta_webhook),
    path('member-invites/<str:token>/', members.invite_detail),
    path('member-invites/<str:token>/accept/', members.accept_invite),
    path('', include(router.urls)),
]
