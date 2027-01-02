from django.contrib import admin
from .models import Invitation, UserProfile, Event, EventGiftLink, EventMember, MessageLog, PlanTier, Payment, Reminder, Gate, CheckIn, AsoEbi, AsoEbiOption, AsoEbiOrder, AsoEbiOrderItem, PayoutAccount, GiftPage, WishlistItem, Gift, PlannerPlan, PlannerClient, PlannerEvent, Refund, ReferralCredit, Wish


@admin.register(Invitation)
class InvitationAdmin(admin.ModelAdmin):
    list_display = ['name', 'seat_number', 'tag', 'rsvp_status', 'party_size', 'arrived_count', 'checked_in_at', 'created_at']
    list_filter = ['rsvp_attending', 'rsvp_responded_at', 'checked_in', 'tag', 'created_at']
    search_fields = ['name', 'seat_number', 'tag']
    readonly_fields = ['id', 'qr_code', 'e_invite_image', 'checked_in', 'checked_in_at', 'arrived_count', 'created_at', 'updated_at']
    
    fieldsets = (
        ('Guest Information', {
            'fields': ('name', 'seat_number', 'tag')
        }),
        ('Generated Content', {
            'fields': ('qr_code', 'e_invite_image')
        }),
        ('Check-in Status', {
            'fields': ('party_size', 'arrived_count', 'checked_in', 'checked_in_at')
        }),
        ('RSVP Status', {
            'fields': ('rsvp_attending', 'rsvp_responded_at')
        }),
        ('Metadata', {
            'fields': ('id', 'created_at', 'updated_at'),
            'classes': ('collapse',)
        }),
    )
    
    actions = ['regenerate_images', 'mark_as_checked_in', 'undo_check_in']

    def rsvp_status(self, obj):
        if not obj.rsvp_responded_at:
            return 'No RSVP'
        return 'Coming' if obj.rsvp_attending else 'Not coming'
    rsvp_status.short_description = 'RSVP'
    
    def regenerate_images(self, request, queryset):
        for invitation in queryset:
            invitation.generate_qr_code()
            invitation.generate_e_invite()
            invitation.save()
        self.message_user(request, f"Regenerated images for {queryset.count()} invitations.")
    regenerate_images.short_description = "Regenerate QR codes and e-invites"
    
    def mark_as_checked_in(self, request, queryset):
        """Check in each whole party, recorded as a staff check-in."""
        import uuid
        from .gate import GateActor, record_check_ins

        count = 0
        for invitation in queryset.filter(checked_in=False).select_related('event'):
            record_check_ins(invitation.event, GateActor(invitation.event, request.user), [{
                'client_id': str(uuid.uuid4()),
                'invitation_id': str(invitation.id),
                'count': invitation.party_size,
            }])
            count += 1
        self.message_user(request, f"Marked {count} invitations as checked in.")
    mark_as_checked_in.short_description = "Mark as checked in"

    def undo_check_in(self, request, queryset):
        from .gate import reset_arrivals

        for invitation in queryset:
            reset_arrivals(invitation)
        self.message_user(request, f"Undid check-in for {queryset.count()} invitations.")
    undo_check_in.short_description = "Undo check-in"


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'brand_name', 'planner_until', 'watermark_override', 'signup_source', 'created_at']
    list_editable = ['watermark_override']
    list_filter = ['signup_source', 'signup_wording']
    raw_id_fields = ['signup_event', 'referred_by']
    search_fields = ['user__email', 'brand_name']


class EventGiftLinkInline(admin.TabularInline):
    model = EventGiftLink
    extra = 0
    fields = ['title', 'url', 'description', 'is_active', 'sort_order']


class EventMemberInline(admin.TabularInline):
    model = EventMember
    fk_name = 'event'
    extra = 0
    fields = ['user', 'role', 'added_by', 'created_at']
    readonly_fields = ['added_by', 'created_at']
    raw_id_fields = ['user']


class ReminderInline(admin.TabularInline):
    model = Reminder
    extra = 0
    fields = ['days_before', 'send_time', 'enabled', 'channel', 'status', 'sent_at', 'sent_count', 'skip_reason']
    readonly_fields = ['status', 'sent_at', 'sent_count', 'skip_reason']


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ['name', 'owner', 'date', 'guest_app_template', 'created_at']
    search_fields = ['name', 'owner__email']
    fields = [
        'name', 'owner', 'date', 'start_time', 'description',
        'venue_name', 'venue_address', 'google_maps_url',
        'parking_info', 'hotel_info', 'travel_note', 'dress_code',
        'background_image', 'theme_hero_image', 'theme_secondary_image',
        'qr_zone', 'name_zone', 'tag_zone',
        'security_pin', 'whatsapp_message_template',
        'theme', 'theme_data', 'guest_app_template', 'features', 'plan_tier', 'second_tier',
        'auto_invites_used', 'auto_reminders_used',
    ]
    readonly_fields = ['auto_invites_used', 'auto_reminders_used']
    inlines = [EventMemberInline, ReminderInline, EventGiftLinkInline]


@admin.register(PlanTier)
class PlanTierAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'price_naira', 'guest_limit', 'extra_pack_price_kobo', 'removes_watermark', 'auto_send', 'auto_reminders', 'gallery', 'is_active', 'sort_order']
    list_editable = ['guest_limit', 'extra_pack_price_kobo', 'is_active', 'sort_order']
    prepopulated_fields = {'code': ('name',)}

    @admin.display(description='Price (₦)', ordering='price_kobo')
    def price_naira(self, obj):
        return f"{obj.price_kobo / 100:,.0f}"


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    """Read-only record of Paystack checkouts. Changes happen only through Paystack."""
    list_display = ['reference', 'user', 'kind', 'event_name', 'tier', 'planner_plan', 'amount_naira', 'credit_kobo', 'status', 'channel', 'paid_at', 'created_at']
    list_filter = ['status', 'kind', 'tier', 'planner_plan', 'channel', 'created_at']
    search_fields = ['reference', 'user__email', 'event_name', 'paystack_transaction_id']
    date_hierarchy = 'created_at'

    @admin.display(description='Amount (₦)', ordering='amount_kobo')
    def amount_naira(self, obj):
        return f"{obj.amount_kobo / 100:,.0f}"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(ReferralCredit)
class ReferralCreditAdmin(admin.ModelAdmin):
    """Credit earned and used. To cancel an entry, set void_at."""
    list_display = ['user', 'kind', 'amount_naira', 'friend', 'payment', 'void_at', 'created_at']
    list_filter = ['kind', 'void_at', 'created_at']
    search_fields = ['user__email', 'friend__email', 'payment__reference']
    readonly_fields = ['user', 'kind', 'amount_kobo', 'friend', 'payment', 'created_at']

    @admin.display(description='Amount (₦)', ordering='amount_kobo')
    def amount_naira(self, obj):
        return f"{obj.amount_kobo / 100:,.0f}"

    def has_add_permission(self, request):
        return False


@admin.register(Refund)
class RefundAdmin(admin.ModelAdmin):
    """Refunds started from the admin app. Read-only: Paystack holds the truth."""
    list_display = ['payment', 'amount_naira', 'status', 'undid_purchase', 'requested_by', 'created_at', 'processed_at']
    list_filter = ['status', 'created_at']
    search_fields = ['payment__reference', 'payment__user__email', 'paystack_refund_id']
    readonly_fields = [field.name for field in Refund._meta.fields]

    @admin.display(description='Amount (₦)', ordering='amount_kobo')
    def amount_naira(self, obj):
        return f"{obj.amount_kobo / 100:,.0f}"

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(PlannerPlan)
class PlannerPlanAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'price_naira', 'days', 'event_limit', 'monthly_guest_limit', 'extra_pack_price_kobo', 'is_active', 'sort_order']
    list_editable = ['days', 'event_limit', 'monthly_guest_limit', 'extra_pack_price_kobo', 'is_active', 'sort_order']
    prepopulated_fields = {'code': ('name',)}

    @admin.display(description='Price (₦)', ordering='price_kobo')
    def price_naira(self, obj):
        return f"{obj.price_kobo / 100:,.0f}"


@admin.register(PlannerClient)
class PlannerClientAdmin(admin.ModelAdmin):
    list_display = ['name', 'planner', 'phone', 'email', 'created_at']
    search_fields = ['name', 'planner__email', 'email', 'phone']


@admin.register(PlannerEvent)
class PlannerEventAdmin(admin.ModelAdmin):
    list_display = ['event', 'planner', 'client', 'covered', 'updated_at']
    list_filter = ['covered']
    search_fields = ['event__name', 'planner__email']
    raw_id_fields = ['event', 'planner', 'client']


@admin.register(MessageLog)
class MessageLogAdmin(admin.ModelAdmin):
    """Every WhatsApp/SMS sent to a guest. Read-only: it's a record."""

    list_display = ['created_at', 'channel', 'provider', 'to', 'status', 'event', 'error']
    list_filter = ['channel', 'provider', 'status']
    search_fields = ['to', 'provider_message_id', 'invitation__name', 'event__name']
    readonly_fields = [field.name for field in MessageLog._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(Gate)
class GateAdmin(admin.ModelAdmin):
    list_display = ['name', 'event', 'created_at']
    search_fields = ['name', 'event__name']


@admin.register(CheckIn)
class CheckInAdmin(admin.ModelAdmin):
    """Read-only record of who came through which gate, and which usher let them in."""

    list_display = ['scanned_at', 'invitation', 'count', 'gate_name', 'usher_name', 'event', 'synced_at']
    list_filter = ['gate_name']
    search_fields = ['invitation__name', 'usher_name', 'event__name']
    readonly_fields = [f.name for f in CheckIn._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


class AsoEbiOptionInline(admin.TabularInline):
    model = AsoEbiOption
    extra = 0
    fields = ['name', 'colour', 'price_kobo', 'quantity_available', 'is_active']


@admin.register(AsoEbi)
class AsoEbiAdmin(admin.ModelAdmin):
    list_display = ['title', 'celebration', 'event', 'is_open', 'online_payments', 'created_at']
    list_filter = ['is_open', 'online_payments']
    search_fields = ['title', 'celebration__name', 'event__name']
    raw_id_fields = ['celebration', 'event', 'created_by']
    inlines = [AsoEbiOptionInline]


class AsoEbiOrderItemInline(admin.TabularInline):
    model = AsoEbiOrderItem
    extra = 0
    readonly_fields = ['option', 'option_name', 'unit_price_kobo', 'quantity']
    can_delete = False


@admin.register(AsoEbiOrder)
class AsoEbiOrderAdmin(admin.ModelAdmin):
    """Read-only. Hosts change orders in the app; in-app payments only through Paystack."""
    list_display = ['buyer_name', 'aso_ebi', 'subtotal_naira', 'fee_kobo', 'status', 'payment_method', 'paid_at', 'created_at']
    list_filter = ['status', 'payment_method', 'created_at']
    search_fields = ['buyer_name', 'buyer_phone', 'paystack_reference', 'aso_ebi__title']
    date_hierarchy = 'created_at'
    inlines = [AsoEbiOrderItemInline]

    @admin.display(description='Amount (₦)', ordering='subtotal_kobo')
    def subtotal_naira(self, obj):
        return f"{obj.subtotal_kobo / 100:,.0f}"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(PayoutAccount)
class PayoutAccountAdmin(admin.ModelAdmin):
    list_display = ['user', 'account_name', 'bank_name', 'subaccount_code', 'updated_at']
    search_fields = ['user__email', 'account_name', 'subaccount_code']
    readonly_fields = ['user', 'bank_code', 'bank_name', 'account_number', 'account_name', 'subaccount_code']

    def has_add_permission(self, request):
        return False


class WishlistItemInline(admin.TabularInline):
    model = WishlistItem
    extra = 0
    fields = ['name', 'price_kobo', 'allow_partial', 'is_active', 'sort_order']


@admin.register(GiftPage)
class GiftPageAdmin(admin.ModelAdmin):
    list_display = ['title', 'celebration', 'event', 'accepts_cash', 'is_open', 'online_payments', 'created_at']
    list_filter = ['is_open', 'online_payments', 'accepts_cash']
    search_fields = ['title', 'celebration__name', 'event__name']
    raw_id_fields = ['celebration', 'event', 'created_by']
    inlines = [WishlistItemInline]


@admin.register(Gift)
class GiftAdmin(admin.ModelAdmin):
    """Read-only. Hosts manage gifts in the app; in-app gifts only through Paystack."""
    list_display = ['giver_name', 'gift_page', 'amount_naira', 'fee_kobo', 'status', 'payment_method', 'received_at', 'created_at']
    list_filter = ['status', 'payment_method', 'created_at']
    search_fields = ['giver_name', 'giver_phone', 'paystack_reference', 'gift_page__title']
    date_hierarchy = 'created_at'

    @admin.display(description='Amount (₦)', ordering='amount_kobo')
    def amount_naira(self, obj):
        return f"{obj.amount_kobo / 100:,.0f}"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Wish)
class WishAdmin(admin.ModelAdmin):
    list_display = ['name', 'event', 'state', 'created_at']
    list_filter = ['state', 'created_at']
    search_fields = ['name', 'message', 'event__name']
    raw_id_fields = ['event', 'invitation']
