from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import InvitationViewSet, EventViewSet
from . import billing
from . import members
from . import asoebi
from . import gift_wall
from . import gifts
from . import hostpay
from . import celebrations
from . import messaging_views
from . import guest_packs, planner
from . import referrals
from . import signups
from . import photo_wall
from . import wallet

router = DefaultRouter()
router.register(r'invitations', InvitationViewSet, basename='invitation')
router.register(r'events', EventViewSet, basename='event')
router.register(r'celebrations', celebrations.CelebrationViewSet, basename='celebration')
router.register(r'aso-ebi', asoebi.AsoEbiViewSet, basename='aso-ebi')
router.register(r'gift-pages', gifts.GiftPageViewSet, basename='gift-pages')

urlpatterns = [
    path('plans/', billing.list_plans),
    path('pricing/', billing.public_pricing),
    path('payments/', billing.list_payments),
    path('payments/verify/', billing.verify_payment),
    path('payments/paystack/webhook/', billing.paystack_webhook),
    path('messaging/channels/', messaging_views.channels),
    path('messaging/termii/webhook/', messaging_views.termii_webhook),
    path('messaging/meta/webhook/', messaging_views.meta_webhook),
    path('messaging/twilio/webhook/', messaging_views.twilio_webhook),
    path('celebration-guests/<uuid:guest_id>/', celebrations.public_guest),
    path('celebration-guests/<uuid:guest_id>/remove-my-details/', celebrations.public_remove_details),
    path('signup-prompts/', signups.prompt_seen),
    path('referrals/', referrals.summary),
    path('planner/', planner.summary),
    path('planner/checkout/', planner.checkout),
    path('planner/guest_pack/', guest_packs.planner_checkout),
    path('planner/events/', planner.events_board),
    path('planner/events/<uuid:event_id>/', planner.event_link),
    path('planner/clients/', planner.clients),
    path('planner/clients/<uuid:client_id>/', planner.client_detail),
    path('payout-account/', hostpay.payout_account),
    path('payout-account/banks/', hostpay.payout_banks),
    path('aso-ebi-shop/<uuid:aso_id>/', asoebi.public_aso_ebi),
    path('aso-ebi-shop/<uuid:aso_id>/orders/', asoebi.public_place_order),
    path('aso-ebi-orders/<uuid:order_id>/', asoebi.public_order),
    path('aso-ebi-orders/<uuid:order_id>/transfer-sent/', asoebi.public_transfer_sent),
    path('aso-ebi-orders/<uuid:order_id>/remove-my-details/', asoebi.public_remove_details),
    path('aso-ebi-orders/<uuid:order_id>/pay/', asoebi.public_pay),
    path('aso-ebi-orders/<uuid:order_id>/verify/', asoebi.public_verify),
    path('gift-wall/<str:key>/', gift_wall.public_wall),
    path('photo-wall/<str:key>/', photo_wall.public_wall),
    path('gift-shop/<uuid:page_id>/', gifts.public_gift_page),
    path('gift-shop/<uuid:page_id>/gifts/', gifts.public_give),
    path('gifts/<uuid:gift_id>/', gifts.public_gift),
    path('gifts/<uuid:gift_id>/transfer-sent/', gifts.public_transfer_sent),
    path('gifts/<uuid:gift_id>/wall/', gifts.public_wall_choice),
    path('gifts/<uuid:gift_id>/remove-my-details/', gifts.public_remove_details),
    path('gifts/<uuid:gift_id>/pay/', gifts.public_pay),
    path('gifts/<uuid:gift_id>/verify/', gifts.public_verify),
    path('member-invites/<str:token>/', members.invite_detail),
    path('member-invites/<str:token>/accept/', members.accept_invite),
    # Apple Wallet's PassKit web service (Apple calls these, not our apps).
    path('wallet/apple/v1/devices/<str:device_id>/registrations/<str:pass_type_id>/<uuid:serial>',
         wallet.apple_registration),
    path('wallet/apple/v1/devices/<str:device_id>/registrations/<str:pass_type_id>',
         wallet.apple_updated_serials),
    path('wallet/apple/v1/passes/<str:pass_type_id>/<uuid:serial>', wallet.apple_latest_pass),
    path('wallet/apple/v1/log', wallet.apple_log),
    path('', include(router.urls)),
]
