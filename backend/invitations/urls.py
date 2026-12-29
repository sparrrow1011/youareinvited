from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import InvitationViewSet, EventViewSet
from . import billing
from . import members
from . import asoebi
from . import celebrations
from . import messaging_views

router = DefaultRouter()
router.register(r'invitations', InvitationViewSet, basename='invitation')
router.register(r'events', EventViewSet, basename='event')
router.register(r'celebrations', celebrations.CelebrationViewSet, basename='celebration')
router.register(r'aso-ebi', asoebi.AsoEbiViewSet, basename='aso-ebi')

urlpatterns = [
    path('plans/', billing.list_plans),
    path('payments/', billing.list_payments),
    path('payments/verify/', billing.verify_payment),
    path('payments/paystack/webhook/', billing.paystack_webhook),
    path('messaging/channels/', messaging_views.channels),
    path('messaging/termii/webhook/', messaging_views.termii_webhook),
    path('messaging/meta/webhook/', messaging_views.meta_webhook),
    path('celebration-guests/<uuid:guest_id>/', celebrations.public_guest),
    path('celebration-guests/<uuid:guest_id>/remove-my-details/', celebrations.public_remove_details),
    path('payout-account/', asoebi.payout_account),
    path('payout-account/banks/', asoebi.payout_banks),
    path('aso-ebi-shop/<uuid:aso_id>/', asoebi.public_aso_ebi),
    path('aso-ebi-shop/<uuid:aso_id>/orders/', asoebi.public_place_order),
    path('aso-ebi-orders/<uuid:order_id>/', asoebi.public_order),
    path('aso-ebi-orders/<uuid:order_id>/transfer-sent/', asoebi.public_transfer_sent),
    path('aso-ebi-orders/<uuid:order_id>/pay/', asoebi.public_pay),
    path('aso-ebi-orders/<uuid:order_id>/verify/', asoebi.public_verify),
    path('member-invites/<str:token>/', members.invite_detail),
    path('member-invites/<str:token>/accept/', members.accept_invite),
    path('', include(router.urls)),
]
