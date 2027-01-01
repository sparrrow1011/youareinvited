from pathlib import Path
import os
from urllib.parse import urlparse
import dj_database_url
from decouple import config
from datetime import timedelta
from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def split_csv(value):
    return [item.strip() for item in value.split(',') if item.strip()]


def append_unique(values, candidate):
    if candidate and candidate not in values:
        return values + [candidate]
    return values


def host_from_url(value):
    if not value:
        return ''
    parsed = urlparse(value if '://' in value else f'https://{value}')
    return parsed.hostname or ''

SECRET_KEY = config('SECRET_KEY', default='django-insecure-change-me-in-production')

DEBUG = config('DEBUG', default='False', cast=bool)

ALLOWED_HOSTS = config(
    'ALLOWED_HOSTS',
    default='127.0.0.1,localhost,.vercel.app',
    cast=split_csv,
)

IS_VERCEL = bool(os.getenv('VERCEL'))
IS_DIGITALOCEAN = bool(os.getenv('DIGITALOCEAN'))
BACKEND_URL = config('BACKEND_URL', default='').strip()
FRONTEND_URL = config('FRONTEND_URL', default='https://www.youare-invited.com').strip().rstrip('/')

# Add Vercel domain
for host in (host_from_url(os.getenv('VERCEL_URL', '')), host_from_url(BACKEND_URL)):
    ALLOWED_HOSTS = append_unique(ALLOWED_HOSTS, host)

# Add DigitalOcean domain (if BACKEND_URL is set)
if IS_DIGITALOCEAN and BACKEND_URL:
    ALLOWED_HOSTS = append_unique(ALLOWED_HOSTS, host_from_url(BACKEND_URL))

# The backend answers on both domains: links and webhooks already in use point at
# the old one, so it must keep working after the move to bidden.live.
for host in ('api.bidden.live', 'backend.v0.youare-invited.com'):
    ALLOWED_HOSTS = append_unique(ALLOWED_HOSTS, host)

# Application definition

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'corsheaders',
    'invitations',
    'storages',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'django_tasks',
    'django_tasks.backends.database',
    'drf_spectacular',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # Serve static files in production
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'api.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'api.wsgi.app'

# Database
DATABASE_URL = config('DATABASE_URL', default='')

if DATABASE_URL:
    DATABASES = {
        'default': dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            # SSL is controlled via ?sslmode= in DATABASE_URL itself,
            # not hardcoded here — allows Docker Postgres (no SSL) and
            # managed cloud DBs (SSL required) to both work correctly.
        )
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# Static files
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
# Do NOT use X-Forwarded-Host: nginx already sets Host: $host correctly, and
# Next.js rewrites add X-Forwarded-Host: localhost:* which would cause
# Django's ALLOWED_HOSTS check to reject API requests from the admin proxy.
USE_X_FORWARDED_HOST = False

# Enable secure settings for Vercel and DigitalOcean production environments
IS_PRODUCTION = IS_VERCEL or IS_DIGITALOCEAN
SECURE_SSL_REDIRECT = config('SECURE_SSL_REDIRECT', default=IS_PRODUCTION, cast=bool)
SESSION_COOKIE_SECURE = config('SESSION_COOKIE_SECURE', default=IS_PRODUCTION, cast=bool)
CSRF_COOKIE_SECURE = config('CSRF_COOKIE_SECURE', default=IS_PRODUCTION, cast=bool)
SECURE_HSTS_SECONDS = config(
    'SECURE_HSTS_SECONDS',
    default=31536000 if IS_PRODUCTION else 0,
    cast=int,
)
SECURE_HSTS_INCLUDE_SUBDOMAINS = config(
    'SECURE_HSTS_INCLUDE_SUBDOMAINS',
    default=IS_PRODUCTION,
    cast=bool,
)
SECURE_HSTS_PRELOAD = config('SECURE_HSTS_PRELOAD', default=False, cast=bool)

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = config(
    'CORS_ALLOWED_ORIGINS',
    default='http://localhost:3000,http://127.0.0.1:3000,https://www.youare-invited.com',
    cast=split_csv,
)
CORS_ALLOWED_ORIGIN_REGEXES = [
    r'^http://localhost:\d+$',
    r'^http://127\.0\.0\.1:\d+$',
]
CORS_ALLOW_CREDENTIALS = True

# CSRF
CSRF_TRUSTED_ORIGINS = config(
    'CSRF_TRUSTED_ORIGINS',
    default='http://localhost:3000,http://127.0.0.1:3000,https://www.youare-invited.com',
    cast=split_csv,
)

# The web app's own domains are always allowed, whatever the environment sets.
for origin in (
    'https://bidden.live',
    'https://www.bidden.live',
    'https://youare-invited.com',
    'https://www.youare-invited.com',
):
    CORS_ALLOWED_ORIGINS = append_unique(CORS_ALLOWED_ORIGINS, origin)
    CSRF_TRUSTED_ORIGINS = append_unique(CSRF_TRUSTED_ORIGINS, origin)

# Super-admin
SUPER_ADMIN_SECRET = config('SUPER_ADMIN_SECRET', default='')
# Strip trailing slash — browsers send Origin without it, so CORS matching must be exact
SUPER_ADMIN_ORIGIN = config('SUPER_ADMIN_ORIGIN', default='').rstrip('/')

# Extend CORS/CSRF to include the admin Vercel deployment if set
if SUPER_ADMIN_ORIGIN and SUPER_ADMIN_ORIGIN not in CORS_ALLOWED_ORIGINS:
    CORS_ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS + [SUPER_ADMIN_ORIGIN]
if SUPER_ADMIN_ORIGIN and SUPER_ADMIN_ORIGIN not in CSRF_TRUSTED_ORIGINS:
    CSRF_TRUSTED_ORIGINS = CSRF_TRUSTED_ORIGINS + [SUPER_ADMIN_ORIGIN]

CORS_ALLOW_HEADERS = list(default_headers) + ['X-Security-Token', 'X-Bidden-Client']

# Django REST Framework
REST_FRAMEWORK = {
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'invitations.authentication.BiddenJWTAuthentication',
        'rest_framework.authentication.SessionAuthentication',
    ],
    # /api/v1/ errors come back as {detail, code, fields?}; /api/ is unchanged.
    'DEFAULT_RENDERER_CLASSES': [
        'invitations.api_errors.BiddenJSONRenderer',
        'rest_framework.renderers.BrowsableAPIRenderer',
    ],
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'DEFAULT_THROTTLE_CLASSES': [
        'invitations.limits.GuestThrottle',
    ],
    # Per address and server process; see invitations/limits.py for what gets which.
    'DEFAULT_THROTTLE_RATES': {
        'anon': '10/min',
        'guest': '300/min',
        'photo_upload': '60/min',
    },
    # nginx is the one proxy in front: count by the address it saw, not by the
    # X-Forwarded-For entries a caller can make up.
    'NUM_PROXIES': 1,
}

AUTHENTICATION_BACKENDS = ['invitations.limits.LimitedModelBackend']

# Sign-in sessions (see invitations/sessions.py). Refresh tokens rotate on every use.
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=1),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=config('WEB_REFRESH_DAYS', default=14, cast=int)),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'UPDATE_LAST_LOGIN': False,
}
APP_REFRESH_TOKEN_LIFETIME = timedelta(days=config('APP_REFRESH_DAYS', default=60, cast=int))

# Phone app settings served at /api/v1/app/config/
APP_MIN_VERSION = config('APP_MIN_VERSION', default='1.0.0')
APP_LATEST_VERSION = config('APP_LATEST_VERSION', default='1.0.0')
APP_ANDROID_STORE_URL = config('APP_ANDROID_STORE_URL', default='')
APP_IOS_STORE_URL = config('APP_IOS_STORE_URL', default='')

# API schema at /api/v1/schema/ and docs at /api/v1/docs/ (staff, or anyone when DEBUG)
SPECTACULAR_SETTINGS = {
    'TITLE': 'bidden API',
    'DESCRIPTION': 'The API shared by the bidden website and phone apps. See docs/API.md.',
    'VERSION': '1',
    'SERVE_INCLUDE_SCHEMA': False,
    'SCHEMA_PATH_PREFIX': r'/api/v1',
    'PREPROCESSING_HOOKS': ['invitations.api_docs.only_v1_paths'],
    'COMPONENT_SPLIT_REQUEST': True,
    'DISABLE_ERRORS_AND_WARNINGS': True,
}

# Email
EMAIL_BACKEND = config('EMAIL_BACKEND', default='django.core.mail.backends.console.EmailBackend')
EMAIL_HOST = config('EMAIL_HOST', default='')
EMAIL_PORT = config('EMAIL_PORT', default=587, cast=int)
EMAIL_USE_TLS = config('EMAIL_USE_TLS', default=True, cast=bool)
EMAIL_USE_SSL = config('EMAIL_USE_SSL', default=False, cast=bool)
EMAIL_HOST_USER = config('EMAIL_HOST_USER', default='')
EMAIL_HOST_PASSWORD = config('EMAIL_HOST_PASSWORD', default='')
# Without a limit, an unreachable mail server hangs the signup request until gunicorn kills it.
EMAIL_TIMEOUT = config('EMAIL_TIMEOUT', default=10, cast=int)
DEFAULT_FROM_EMAIL = config('DEFAULT_FROM_EMAIL', default='noreply@youare-invited.com')

# Erase guests' phone numbers, meals, allergies and notes this many months after
# their event. 0 = never. Erasing can't be undone: check the effect first with
# `python manage.py erase_old_guest_details --months 6 --dry-run`.
GUEST_DATA_RETENTION_MONTHS = config('GUEST_DATA_RETENTION_MONTHS', default=0, cast=int)

# Google OAuth
GOOGLE_CLIENT_ID = config('GOOGLE_CLIENT_ID', default='')

# Media storage — AWS S3
AWS_ACCESS_KEY_ID = config('AWS_ACCESS_KEY_ID', default='').strip()
AWS_SECRET_ACCESS_KEY = config('AWS_SECRET_ACCESS_KEY', default='').strip()
AWS_STORAGE_BUCKET_NAME = config('AWS_STORAGE_BUCKET_NAME', default='').strip()
AWS_S3_REGION_NAME = config('AWS_S3_REGION_NAME', default='us-east-1').strip()
# Optional: custom domain / CloudFront CDN URL (no trailing slash)
AWS_S3_CUSTOM_DOMAIN = config('AWS_S3_CUSTOM_DOMAIN', default='').strip()

USE_S3_STORAGE = bool(AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY and AWS_STORAGE_BUCKET_NAME)

if USE_S3_STORAGE:
    # Files are served publicly — disable query-string authentication
    AWS_QUERYSTRING_AUTH = False
    # Overwrite existing files at the same path (templates + invite images are deterministic)
    AWS_S3_FILE_OVERWRITE = True
    AWS_S3_OBJECT_PARAMETERS = {'CacheControl': 'max-age=86400'}
    _s3_domain = AWS_S3_CUSTOM_DOMAIN or f"{AWS_STORAGE_BUCKET_NAME}.s3.{AWS_S3_REGION_NAME}.amazonaws.com"
    MEDIA_URL = f"https://{_s3_domain}/"

STORAGES = {
    'default': {
        'BACKEND': (
            'storages.backends.s3boto3.S3Boto3Storage'
            if USE_S3_STORAGE
            else 'django.core.files.storage.FileSystemStorage'
        ),
    },
    'staticfiles': {
        'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage',
    },
    # Files only the app may hand out (card PDFs hold every guest's gate QR).
    # Never under MEDIA_ROOT, which /media/ serves to anyone; on S3 the
    # objects are private and any URL is signed.
    'private': (
        {
            'BACKEND': 'storages.backends.s3boto3.S3Boto3Storage',
            'OPTIONS': {
                'location': 'private',
                'default_acl': 'private',
                'querystring_auth': True,
                'custom_domain': None,
                'file_overwrite': False,
                'object_parameters': {'CacheControl': 'private, no-store'},
            },
        }
        if USE_S3_STORAGE
        else {
            'BACKEND': 'django.core.files.storage.FileSystemStorage',
            'OPTIONS': {'location': str(BASE_DIR / 'private_media'), 'base_url': None},
        }
    ),
}


# ── Background jobs ───────────────────────────────────────────
# Jobs are stored in the main database and run by a separate worker process:
#   python manage.py db_worker
# Set TASKS_BACKEND=immediate to run jobs inline (no worker), e.g. on hosts
# that cannot run a long-lived worker such as Vercel.
_TASK_BACKENDS = {
    'database': 'django_tasks.backends.database.DatabaseBackend',
    'immediate': 'django_tasks.backends.immediate.ImmediateBackend',
}
_task_backend_name = config(
    'TASKS_BACKEND',
    default='immediate' if IS_VERCEL else 'database',
).strip().lower()
if _task_backend_name not in _TASK_BACKENDS:
    raise ImproperlyConfigured(
        f"TASKS_BACKEND must be one of {', '.join(_TASK_BACKENDS)}; got {_task_backend_name!r}."
    )
TASKS = {
    'default': {
        'BACKEND': _TASK_BACKENDS[_task_backend_name],
    },
}


# ── Payments (Paystack) ───────────────────────────────────────
# Use test keys (sk_test_…) locally. The webhook URL to set in the Paystack
# dashboard is {BACKEND_URL}/api/payments/paystack/webhook/.
PAYSTACK_SECRET_KEY = config('PAYSTACK_SECRET_KEY', default='').strip()
PAYSTACK_BASE_URL = config('PAYSTACK_BASE_URL', default='https://api.paystack.co').strip().rstrip('/')

# Hosts bring hosts (invitations/referrals.py): credit for a new host's first plan
# payment, as a share of it up to a cap. 0 percent turns earning off.
REFERRAL_CREDIT_PERCENT = config('REFERRAL_CREDIT_PERCENT', default=20, cast=int)
REFERRAL_CREDIT_MAX_KOBO = config('REFERRAL_CREDIT_MAX_KOBO', default=500000, cast=int)

# Aso-ebi and gifts paid in the app go straight to the host's bank through a
# Paystack subaccount. Off until host bank checks and payout terms are ready;
# hosts can still collect by bank transfer and mark payments received.
# (The ASO_EBI_* names are the earlier names and still work.)
HOST_PAYMENTS_ONLINE = config(
    'HOST_PAYMENTS_ONLINE', default=config('ASO_EBI_ONLINE_PAYMENTS', default=False, cast=bool), cast=bool,
)
# Fee the payer adds on top of in-app payments: a percentage plus a flat amount
# (kobo). It must cover Paystack's own fee (1.5% + ₦100, capped at ₦2,000),
# which comes out of bidden's share so the host gets the full amount.
HOST_PAYMENTS_FEE_PERCENT = config(
    'HOST_PAYMENTS_FEE_PERCENT', default=config('ASO_EBI_FEE_PERCENT', default=3.0, cast=float), cast=float,
)
HOST_PAYMENTS_FEE_FLAT_KOBO = config(
    'HOST_PAYMENTS_FEE_FLAT_KOBO', default=config('ASO_EBI_FEE_FLAT_KOBO', default=10000, cast=int), cast=int,
)

# Messaging. Termii can send both WhatsApp (approved templates) and SMS, billed in
# naira. Each Termii account has its own base URL (shown on the dashboard).
TERMII_API_KEY = config('TERMII_API_KEY', default='').strip()
TERMII_BASE_URL = (config('TERMII_BASE_URL', default='').strip() or 'https://api.ng.termii.com').rstrip('/')
TERMII_SENDER_ID = config('TERMII_SENDER_ID', default='').strip()  # 3-11 characters, approved by Termii
# 'dnd' reaches numbers on Do Not Disturb (Termii must enable it); 'generic' doesn't.
TERMII_SMS_ROUTE = (config('TERMII_SMS_ROUTE', default='').strip() or 'dnd')
TERMII_WHATSAPP_DEVICE_ID = config('TERMII_WHATSAPP_DEVICE_ID', default='').strip()
TERMII_WHATSAPP_TEMPLATE_ID = config('TERMII_WHATSAPP_TEMPLATE_ID', default='').strip()
# Approved reminder template (same placeholders as the invitation one). Without
# it, reminders go by SMS.
TERMII_WHATSAPP_REMINDER_TEMPLATE_ID = config('TERMII_WHATSAPP_REMINDER_TEMPLATE_ID', default='').strip()
# Placeholder keys of the approved invitation template, in this order: guest
# name, event name, invitation link (listed on Termii's Device Subscription page).
TERMII_WHATSAPP_TEMPLATE_KEYS = (config('TERMII_WHATSAPP_TEMPLATE_KEYS', default='').strip() or 'name,event,link')
# Secret Termii signs delivery reports with (X-Termii-Signature, HMAC-SHA512).
TERMII_WEBHOOK_SECRET = config('TERMII_WEBHOOK_SECRET', default='').strip()
# WhatsApp straight through Meta's Cloud API (WHATSAPP_PROVIDER=meta). SMS stays with Termii.
# Use a permanent system-user token; the dashboard's test token expires within a day.
META_WHATSAPP_ACCESS_TOKEN = config('META_WHATSAPP_ACCESS_TOKEN', default='').strip()
META_WHATSAPP_PHONE_NUMBER_ID = config('META_WHATSAPP_PHONE_NUMBER_ID', default='').strip()  # not the number itself
META_WHATSAPP_TEMPLATE_NAME = config('META_WHATSAPP_TEMPLATE_NAME', default='').strip()
# Approved reminder template (same placeholders). Without it, reminders go by SMS.
META_WHATSAPP_REMINDER_TEMPLATE_NAME = config('META_WHATSAPP_REMINDER_TEMPLATE_NAME', default='').strip()
# Must match the language the templates were approved in, e.g. en, en_US or en_GB.
META_WHATSAPP_TEMPLATE_LANGUAGE = (config('META_WHATSAPP_TEMPLATE_LANGUAGE', default='').strip() or 'en')
# Placeholders for guest name, event name and link, in that order. '1,2,3' for numbered templates.
META_WHATSAPP_TEMPLATE_KEYS = (config('META_WHATSAPP_TEMPLATE_KEYS', default='').strip() or 'name,event,link')
# Signs webhook calls (X-Hub-Signature-256): the app's secret, under App settings > Basic.
META_APP_SECRET = config('META_APP_SECRET', default='').strip()
# Any random string; the same one goes in the App Dashboard next to the webhook URL.
META_WEBHOOK_VERIFY_TOKEN = config('META_WEBHOOK_VERIFY_TOKEN', default='').strip()
META_GRAPH_API_VERSION = (config('META_GRAPH_API_VERSION', default='').strip() or 'v27.0')
# WhatsApp through Twilio (WHATSAPP_PROVIDER=twilio). Also needs BACKEND_URL, for delivery reports.
TWILIO_ACCOUNT_SID = config('TWILIO_ACCOUNT_SID', default='').strip()
TWILIO_AUTH_TOKEN = config('TWILIO_AUTH_TOKEN', default='').strip()  # also signs delivery reports
TWILIO_WHATSAPP_NUMBER = config('TWILIO_WHATSAPP_NUMBER', default='').strip()  # +18165550100
# Approved Content templates (HX...) with {{1}} guest name, {{2}} event name, {{3}} link.
TWILIO_WHATSAPP_TEMPLATE_SID = config('TWILIO_WHATSAPP_TEMPLATE_SID', default='').strip()
# Without it, reminders go by SMS.
TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID = config('TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID', default='').strip()
# Who gets an email when the Twilio balance drops below this (see balance_alerts.py).
ALERT_EMAILS = config('ALERT_EMAILS', default='', cast=split_csv)
TWILIO_LOW_BALANCE = config('TWILIO_LOW_BALANCE', default='').strip() or '20'
# Which provider sends automatic WhatsApp messages: 'termii', 'meta' or 'twilio'.
WHATSAPP_PROVIDER = (config('WHATSAPP_PROVIDER', default='').strip() or 'termii').lower()

# Wallet passes (workplan A2). Each wallet switches on once its keys are set;
# see docs/WALLET_SETUP.md. Certificates and keys are base64-encoded PEM (or JSON).
APPLE_WALLET_PASS_TYPE_ID = config('APPLE_WALLET_PASS_TYPE_ID', default='').strip()
APPLE_WALLET_TEAM_ID = config('APPLE_WALLET_TEAM_ID', default='').strip()
APPLE_WALLET_CERT_B64 = config('APPLE_WALLET_CERT_B64', default='').strip()
APPLE_WALLET_KEY_B64 = config('APPLE_WALLET_KEY_B64', default='').strip()
APPLE_WALLET_KEY_PASSWORD = config('APPLE_WALLET_KEY_PASSWORD', default='')
APPLE_WALLET_WWDR_B64 = config('APPLE_WALLET_WWDR_B64', default='').strip()
APPLE_WALLET_APNS_HOST = config('APPLE_WALLET_APNS_HOST', default='https://api.push.apple.com').strip().rstrip('/')
# Must be https in production; Apple Wallet refuses plain http.
WALLET_WEB_SERVICE_URL = (
    config('WALLET_WEB_SERVICE_URL', default='').strip().rstrip('/')
    or (f'{BACKEND_URL.rstrip("/")}/api/wallet/apple' if BACKEND_URL else '')
)
GOOGLE_WALLET_ISSUER_ID = config('GOOGLE_WALLET_ISSUER_ID', default='').strip()
GOOGLE_WALLET_SERVICE_ACCOUNT_B64 = config('GOOGLE_WALLET_SERVICE_ACCOUNT_B64', default='').strip()
