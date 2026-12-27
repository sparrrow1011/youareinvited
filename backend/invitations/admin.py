from django.contrib import admin
from .models import Invitation, UserProfile, Event, EventGiftLink, EventMember, MessageLog, PlanTier, Payment, Reminder


@admin.register(Invitation)
class InvitationAdmin(admin.ModelAdmin):
    list_display = ['name', 'seat_number', 'tag', 'rsvp_status', 'checked_in', 'checked_in_at', 'created_at']
    list_filter = ['rsvp_attending', 'rsvp_responded_at', 'checked_in', 'tag', 'created_at']
    search_fields = ['name', 'seat_number', 'tag']
    readonly_fields = ['id', 'qr_code', 'e_invite_image', 'checked_in_at', 'created_at', 'updated_at']
    
    fieldsets = (
        ('Guest Information', {
            'fields': ('name', 'seat_number', 'tag')
        }),
        ('Generated Content', {
            'fields': ('qr_code', 'e_invite_image')
        }),
        ('Check-in Status', {
            'fields': ('checked_in', 'checked_in_at')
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
        from django.utils import timezone
        count = queryset.filter(checked_in=False).update(
            checked_in=True,
            checked_in_at=timezone.now()
        )
        self.message_user(request, f"Marked {count} invitations as checked in.")
    mark_as_checked_in.short_description = "Mark as checked in"
    
    def undo_check_in(self, request, queryset):
        count = queryset.update(checked_in=False, checked_in_at=None)
        self.message_user(request, f"Undid check-in for {count} invitations.")
    undo_check_in.short_description = "Undo check-in"


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'brand_name', 'plan', 'watermark_override', 'created_at']
    list_editable = ['plan', 'watermark_override']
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
        'parking_info', 'hotel_info', 'travel_note',
        'background_image', 'theme_hero_image', 'theme_secondary_image',
        'qr_zone', 'name_zone', 'tag_zone',
        'security_pin', 'whatsapp_message_template',
        'theme', 'theme_data', 'guest_app_template', 'features', 'plan_tier',
    ]
    inlines = [EventMemberInline, ReminderInline, EventGiftLinkInline]


@admin.register(PlanTier)
class PlanTierAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'price_naira', 'guest_limit', 'removes_watermark', 'auto_send', 'gallery', 'is_active', 'sort_order']
    list_editable = ['guest_limit', 'is_active', 'sort_order']
    prepopulated_fields = {'code': ('name',)}

    @admin.display(description='Price (₦)', ordering='price_kobo')
    def price_naira(self, obj):
        return f"{obj.price_kobo / 100:,.0f}"


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    """Read-only record of Paystack checkouts. Changes happen only through Paystack."""
    list_display = ['reference', 'user', 'event_name', 'tier', 'amount_naira', 'status', 'channel', 'paid_at', 'created_at']
    list_filter = ['status', 'tier', 'channel', 'created_at']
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
