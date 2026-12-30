"""api URL Configuration

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/4.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.conf import settings
from django.contrib import admin
from django.urls import path, include, re_path
from django.http import JsonResponse
from django.views.static import serve
from invitations.auth_views import (
    register,
    login,
    logout,
    me,
    account_settings,
    export_account_data,
    delete_account,
    verify_email,
    resend_verification,
    google_auth,
)
from invitations.sessions import RefreshView
from invitations.signups import superadmin_signup_sources
from invitations.superadmin_views import (
    superadmin_stats,
    superadmin_growth,
    superadmin_users,
    superadmin_user_detail,
    superadmin_user_events,
    superadmin_event_detail,
)
from invitations import admin_payments, api_docs

def health_check(_request):
    return JsonResponse({"status": "ok", "service": "you_are_invited_api lrst"})


# The API the website and the phone apps share. It is served twice:
#   /api/     the website (unchanged error shapes)
#   /api/v1/  the apps (versioned, one error shape, documented schema)
# Both run the same views.
shared_api = [
    path('', include('invitations.urls')),
    path('auth/register/', register),
    path('auth/login/', login),
    path('auth/refresh/', RefreshView.as_view()),
    path('auth/logout/', logout),
    path('auth/me/', me),
    path('auth/settings/', account_settings),
    path('auth/export/', export_account_data),
    path('auth/delete/', delete_account),
    path('auth/verify-email/', verify_email),
    path('auth/resend-verification/', resend_verification),
    path('auth/google/', google_auth),
]

v1_only = [
    path('app/config/', api_docs.app_config, name='app-config'),
    path('schema/', api_docs.SchemaView.as_view(), name='schema'),
    path('docs/', api_docs.DocsView.as_view(url_name='v1:schema'), name='docs'),
]

# The admin panel's endpoints stay on /api/ only.
superadmin_api = [
    path('api/superadmin/stats/', superadmin_stats),
    path('api/superadmin/growth/', superadmin_growth),
    path('api/superadmin/signup-sources/', superadmin_signup_sources),
    path('api/superadmin/users/', superadmin_users),
    path('api/superadmin/users/<int:user_id>/', superadmin_user_detail),
    path('api/superadmin/users/<int:user_id>/events/', superadmin_user_events),
    path('api/superadmin/events/<uuid:event_id>/', superadmin_event_detail),
    path('api/superadmin/payments/', admin_payments.payments),
    path('api/superadmin/payments/<uuid:payment_id>/refund/', admin_payments.refund),
    path('api/superadmin/guest-payments/', admin_payments.guest_payments),
    path('api/superadmin/payouts/', admin_payments.payouts),
]

urlpatterns = [
    path('', health_check),
    path('admin/', admin.site.urls),
    # Namespaced so its route names don't shadow the /api/ ones in reverse().
    path('api/v1/', include((shared_api + v1_only, 'v1'), namespace='v1')),
    path('api/', include(shared_api)),
    *superadmin_api,
]

if not settings.USE_S3_STORAGE and not settings.IS_VERCEL:
    urlpatterns += [
        re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
    ]
