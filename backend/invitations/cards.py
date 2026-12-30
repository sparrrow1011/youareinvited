"""
Invitation cards drawn to match the event's template (roadmap 2.5).

One card layout, styled per template: colours, fonts, a motif and the
template's own wording. The same card is used for the WhatsApp image and
for printing, so it is drawn at print size (A5 proportions) and scaled
down for sharing.

Fonts ship with the app (invitations/fonts, SIL Open Font License) because
the server image has no system fonts.
"""

from __future__ import annotations

import math
import random
import unicodedata
from dataclasses import dataclass, field, replace
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_DIR = Path(__file__).resolve().parent / 'fonts'

# A5 proportions (148 x 210 mm). 1240 px wide is about 210 dpi on A5.
CARD_WIDTH = 1240
CARD_HEIGHT = 1754
SHARE_WIDTH = 800  # WhatsApp / download image


@dataclass(frozen=True)
class Style:
    bg: str
    ink: str
    accent: str
    muted: str
    line: str
    display: str = 'Newsreader.ttf'
    display_weight: int = 400
    label: str = 'JosefinSans.ttf'
    kicker: str = "You're invited"
    guest_label: str = 'Admit'
    motif: str = 'frame'
    extra: dict = field(default_factory=dict)


STYLES: dict[str, Style] = {
    # No template chosen: bidden's own colours.
    '': Style(bg='#F4F1EA', ink='#22201C', accent='#1F6F66', muted='#6E6A62', line='#CFC8BA'),
    'wedding': Style(
        bg='#F6EFE4', ink='#211D18', accent='#8E7347', muted='#6F6457', line='#D8C7A8',
        kicker='Together with their families', guest_label='Kindly reserved for', motif='frame',
    ),
    'birthday': Style(
        bg='#14120F', ink='#F8F2E8', accent='#E6BF68', muted='#BCAE98', line='#5A4A2E',
        kicker='Birthday celebration', guest_label='Special guest', motif='sparkle',
    ),
    'trad': Style(
        bg='#F6EEDF', ink='#2A1C14', accent='#B8432B', muted='#7A6450', line='#C9963A',
        kicker='Traditional engagement', guest_label='You are welcome', motif='stripes',
        extra={'green': '#1E4A38', 'gold': '#C9963A'},
    ),
    'whitewedding': Style(
        bg='#FBFAF5', ink='#2B3A2F', accent='#6E8B6A', muted='#66705F', line='#9DB394',
        kicker='Together with their families', guest_label='Reserved for', motif='arch',
    ),
    'jubilee': Style(
        bg='#0F2A22', ink='#F7F1E3', accent='#C9A55A', muted='#BFC8BE', line='#C9A55A',
        kicker='You are invited to celebrate', guest_label='An honoured guest', motif='gilded',
    ),
    'kids': Style(
        bg='#FFF7E8', ink='#1F2A44', accent='#D9441F', muted='#55607A', line='#3FA7D6',
        display='Manrope.ttf', display_weight=800, kicker='Come and party!', guest_label='Party guest',
        motif='balloons', extra={'flags': ['#F2542D', '#FFC53D', '#3FA7D6', '#59A96A']},
    ),
    'graduation': Style(
        bg='#F6F2E9', ink='#1B2233', accent='#1B2A4A', muted='#5E6576', line='#C8A04A',
        kicker='Please join us to celebrate', guest_label='Admit', motif='mortarboard',
    ),
    'gala': Style(
        bg='#0E0E10', ink='#F4EFE4', accent='#D4B676', muted='#B9B2A3', line='#D4B676',
        display='JosefinSans.ttf', display_weight=300, kicker='You are cordially invited', guest_label='Admit',
        motif='deco',
    ),
    'introduction': Style(
        bg='#F5EBDD', ink='#3B2416', accent='#A4492A', muted='#7A5C44', line='#C08A2E',
        kicker='An introduction', guest_label='You are welcome', motif='calabash',
        extra={'gold': '#C08A2E', 'kola': '#7A3B1E'},
    ),
    'owambe': Style(
        bg='#24062F', ink='#FFF6E5', accent='#F4C430', muted='#D9B8DD', line='#7B3D80',
        display='NotoSerif.ttf', display_weight=800, kicker="It's an owambe",
        guest_label='Special guest', motif='confetti', extra={'magenta': '#E0218A'},
    ),
    'naming': Style(
        bg='#EAF3F8', ink='#28343C', accent='#5B88A8', muted='#6C7C86', line='#C9DCE7',
        kicker='Naming ceremony', guest_label='Welcome', motif='soft',
        extra={'sage': '#7F9C86', 'blush': '#F3DCD4'},
    ),
    'thanksgiving': Style(
        bg='#FAF6EE', ink='#1C2232', accent='#17284A', muted='#6A6F7C', line='#B8913E',
        display='NotoSerif.ttf', kicker='Thanksgiving service', guest_label='Reserved for', motif='double',
    ),
    'remembrance': Style(
        bg='#F2F0EC', ink='#2E2F33', accent='#8C7FA6', muted='#76757C', line='#DCD6E6',
        kicker='Celebrating the life of', guest_label='With gratitude for your presence', motif='frame',
    ),
}


# The host's colour option for a theme (B6), keyed like web/src/themes/colourways.ts.
# The first option on the web ("classic") is the theme as designed, so it has no entry.
COLOURWAYS: dict[str, dict[str, dict]] = {
    'wedding': {
        'sage': {'bg': '#F3F2EA', 'ink': '#1C2620', 'accent': '#5E7A62', 'muted': '#5F6B60', 'line': '#C9D3C1'},
        'blush': {'bg': '#F8EEEA', 'ink': '#2A1A1C', 'accent': '#A86E64', 'muted': '#7A6260', 'line': '#E2C6BF'},
    },
    'birthday': {
        'emerald': {'bg': '#0D261C', 'muted': '#A9BDB2', 'line': '#2F5A46'},
        'wine': {'bg': '#240D12', 'muted': '#C9A9AE', 'line': '#5A2A33'},
    },
    'trad': {
        'emerald': {'accent': '#1E6B47', 'ink': '#14261C', 'muted': '#4F6A5B', 'extra': {'green': '#0F3326', 'gold': '#C9963A'}},
        'royal': {
            'bg': '#EEF1F6', 'ink': '#141B2D', 'accent': '#1F3F8A', 'muted': '#5A6478', 'line': '#9AA4B2',
            'extra': {'green': '#13285A', 'gold': '#9AA4B2'},
        },
    },
    'whitewedding': {
        'blue': {'bg': '#FAFBFC', 'ink': '#23303B', 'accent': '#5F7E99', 'muted': '#5E6A75', 'line': '#A7BCCB'},
        'blush': {'bg': '#FCF8F6', 'ink': '#3A2A27', 'accent': '#B07B70', 'muted': '#7A6460', 'line': '#D9B8A8'},
    },
    'jubilee': {
        'purple': {'bg': '#2A1636', 'muted': '#CFC2D6'},
        'burgundy': {'bg': '#3A0F18', 'muted': '#D9C2C2'},
    },
    'kids': {
        'pastel': {
            'bg': '#FFF6F8', 'ink': '#3A2E4A', 'accent': '#C8557D', 'muted': '#6E6380', 'line': '#8CC7EE',
            'extra': {'flags': ['#E9799E', '#F7D774', '#8CC7EE', '#7FCDB5']},
        },
        'ocean': {
            'bg': '#F1F8FB', 'ink': '#13304F', 'accent': '#1F6FC0', 'muted': '#4D6680', 'line': '#2E86DE',
            'extra': {'flags': ['#FF7F5C', '#FFD166', '#2E86DE', '#2EC4B6']},
        },
    },
    'graduation': {
        'maroon': {'accent': '#5A1A24', 'ink': '#2A1519', 'muted': '#6E5A5C'},
        'green': {'bg': '#F2F4F1', 'accent': '#1D4A3A', 'ink': '#17251F', 'muted': '#56645D', 'line': '#9AA6AD'},
    },
    'gala': {
        'midnight': {'bg': '#0D1630', 'ink': '#F1F3F7', 'accent': '#C4CAD4', 'muted': '#A7AFC0', 'line': '#C4CAD4'},
        'oxblood': {'bg': '#2B0B10', 'muted': '#C9B3AE'},
    },
    'introduction': {
        'green': {'accent': '#2F5D3A', 'ink': '#1F2A1E', 'muted': '#56664F', 'extra': {'gold': '#C08A2E', 'kola': '#6B4A1E'}},
        'indigo': {
            'bg': '#EEF0F6', 'accent': '#27346B', 'ink': '#161C33', 'muted': '#555D7A', 'line': '#C08A2E',
            'extra': {'gold': '#C08A2E', 'kola': '#7A3B1E'},
        },
    },
    'owambe': {
        'emerald': {'bg': '#062A1E', 'muted': '#BFD8CB', 'line': '#2F6B52', 'extra': {'magenta': '#E8743B'}},
        'royal': {'bg': '#0A1440', 'muted': '#C3CCEB', 'line': '#3A4C9A', 'extra': {'magenta': '#2EC4D6'}},
    },
    'naming': {
        'pink': {'bg': '#FBEDEF', 'accent': '#C27A8A', 'line': '#EFCFD5', 'extra': {'sage': '#B8956A', 'blush': '#F6D7DC'}},
        'butter': {'bg': '#FBF4DF', 'accent': '#A8843A', 'line': '#EADCB4', 'extra': {'sage': '#7F9C86', 'blush': '#F3E3C0'}},
    },
    'thanksgiving': {
        'emerald': {'accent': '#14412F', 'ink': '#152A22'},
        'burgundy': {'accent': '#5A1A2B', 'ink': '#2A1218'},
    },
    'remembrance': {
        'navy': {'accent': '#3E5577', 'line': '#D5DDE8'},
        'gold': {'bg': '#F3EEE3', 'accent': '#9A7B3F', 'line': '#E8DDC6'},
    },
}


def style_for(theme: str, colourway: str = '') -> Style:
    base = STYLES.get(theme or '', STYLES[''])
    swaps = COLOURWAYS.get(theme or '', {}).get(colourway or '')
    if not swaps:
        return base
    swaps = dict(swaps)
    extra = {**base.extra, **swaps.pop('extra', {})}
    return replace(base, extra=extra, **swaps)


# ── fonts and text ────────────────────────────────────────────────────────


@lru_cache(maxsize=128)
def font(name: str, size: int, weight: int = 400) -> ImageFont.FreeTypeFont:
    """A bundled variable font at one size and weight."""
    loaded = ImageFont.truetype(str(FONT_DIR / name), max(int(size), 6))
    try:
        loaded.set_variation_by_axes([weight])
    except (OSError, AttributeError):
        pass  # not a variable font, or FreeType without variation support
    return loaded


# The bundled fonts cover Latin-1 plus a little more. Letters outside that
# (e.g. Yoruba ẹ, ọ, ṣ) lose their marks rather than printing as boxes.
_EXTRA = {0x131, 0x152, 0x153, 0x20A6, 0x20AC, 0x2122} | set(range(0x2010, 0x2027))


def _supported(char: str) -> bool:
    return ord(char) <= 0xFF or ord(char) in _EXTRA


def printable(value: object) -> str:
    text = unicodedata.normalize('NFC', str(value or '')).strip()
    out = []
    for char in text:
        if _supported(char):
            out.append(char)
            continue
        base = ''.join(c for c in unicodedata.normalize('NFD', char) if _supported(c))
        out.append(base)
    return ''.join(out)


def _text_width(draw: ImageDraw.ImageDraw, text: str, typeface, tracking: float = 0) -> float:
    if not text:
        return 0
    width = draw.textlength(text, font=typeface)
    return width + tracking * (len(text) - 1)


def _wrap(draw, text: str, typeface, max_width: float, max_lines: int) -> list[str] | None:
    """Greedy word wrap. None when the text needs more than max_lines."""
    lines: list[str] = []
    current = ''
    for word in text.split():
        candidate = f'{current} {word}'.strip()
        if _text_width(draw, candidate, typeface) <= max_width or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    if len(lines) > max_lines or any(_text_width(draw, line, typeface) > max_width for line in lines):
        return None
    return lines


def _fit(draw, text, name, weight, start, minimum, max_width, max_lines):
    """Largest size (from start down to minimum) at which text wraps into max_lines."""
    size = start
    while size > minimum:
        typeface = font(name, size, weight)
        lines = _wrap(draw, text, typeface, max_width, max_lines)
        if lines:
            return typeface, lines
        size -= 4
    typeface = font(name, minimum, weight)
    return typeface, _wrap(draw, text, typeface, max_width, 99) or [text]


class Canvas:
    """Draws a centred column of text from the top down."""

    def __init__(self, image: Image.Image, style: Style):
        self.image = image
        self.draw = ImageDraw.Draw(image)
        self.style = style
        self.width, self.height = image.size
        self.y = 0.0
        self.dry = False  # measure only: move y without drawing
        self.scale = 1.0  # sizes in _content are multiplied by this

    def centred(self, text, typeface, fill, tracking=0.0, line_gap=1.0):
        if not text:
            return
        ascent, descent = typeface.getmetrics()
        line_height = (ascent + descent) * line_gap
        if self.dry:
            self.y += line_height
            return
        width = _text_width(self.draw, text, typeface, tracking)
        x = (self.width - width) / 2
        if tracking:
            for char in text:
                self.draw.text((x, self.y), char, font=typeface, fill=fill)
                x += self.draw.textlength(char, font=typeface) + tracking
        else:
            self.draw.text((x, self.y), text, font=typeface, fill=fill)
        self.y += line_height

    def label(self, text, size, fill, weight=600):
        """Small spaced-out capitals."""
        text = printable(text).upper()
        typeface = font(self.style.label, size, weight)
        tracking = size * 0.28
        max_width = self.width * 0.8
        while size > 14 and _text_width(self.draw, text, typeface, tracking) > max_width:
            size -= 2
            typeface = font(self.style.label, size, weight)
            tracking = size * 0.28
        self.centred(text, typeface, fill, tracking=tracking, line_gap=1.45)

    def block(self, text, name, weight, start, minimum, fill, max_lines, width_ratio=0.8, line_gap=0.96):
        text = printable(text)
        if not text:
            return
        typeface, lines = _fit(self.draw, text, name, weight, start, minimum, self.width * width_ratio, max_lines)
        for line in lines:
            self.centred(line, typeface, fill, line_gap=line_gap)

    def rule(self, colour, length=110, gap=40):
        self.y += gap
        if not self.dry:
            self.draw.line(
                [(self.width / 2 - length / 2, self.y), (self.width / 2 + length / 2, self.y)],
                fill=colour, width=3,
            )
        self.y += gap


# ── motifs ────────────────────────────────────────────────────────────────


def _motif(canvas: Canvas) -> tuple[int, int]:
    """Draw the template's background motif. Returns (top, bottom) content bounds."""
    draw, style, w, h = canvas.draw, canvas.style, canvas.width, canvas.height
    motif = style.motif
    if motif == 'stripes':
        colours = [style.accent, style.extra['gold'], style.extra['green'], style.extra['gold'], style.bg]
        stripe = 14
        for band_top in (0, h - 70):
            for i in range(0, w, stripe):
                draw.rectangle([i, band_top, i + stripe, band_top + 70], fill=colours[(i // stripe) % len(colours)])
        return 150, h - 140
    if motif == 'confetti':
        rng = random.Random(7)  # same confetti on every card
        palette = [style.accent, style.extra['magenta'], '#FFF6E5']
        for _ in range(260):
            x, y = rng.randrange(w), rng.randrange(h)
            if 120 < x < w - 120 and 110 < y < h - 110:
                continue  # keep the words clear
            r = rng.randrange(5, 13)
            draw.ellipse([x - r, y - r, x + r, y + r], fill=rng.choice(palette))
        return 130, h - 120
    if motif == 'soft':
        draw.ellipse([-260, -260, 520, 460], fill=style.extra['blush'])
        draw.ellipse([w - 420, h - 380, w + 260, h + 260], fill='#DCEBDF')
        draw.rounded_rectangle([60, 60, w - 60, h - 60], radius=60, outline=style.line, width=3)
        return 140, h - 130
    if motif == 'double':
        draw.rectangle([44, 44, w - 44, h - 44], outline=style.line, width=4)
        draw.rectangle([62, 62, w - 62, h - 62], outline=style.line, width=1)
        draw.rectangle([0, 0, w, 300], fill=style.accent)
        draw.rectangle([44, 44, w - 44, 300], outline=style.line, width=4)
        return 96, h - 120
    if motif == 'arch':
        # A church window: an arched outline with a finer one inside.
        for inset, colour, width in ((70, style.line, 3), (88, style.accent, 1)):
            radius = (w - 2 * inset) // 2
            draw.arc([inset, inset, w - inset, inset + 2 * radius], 180, 360, fill=colour, width=width)
            draw.line([inset, inset + radius, inset, h - inset], fill=colour, width=width)
            draw.line([w - inset, inset + radius, w - inset, h - inset], fill=colour, width=width)
            draw.line([inset, h - inset, w - inset, h - inset], fill=colour, width=width)
        return 300, h - 150
    if motif == 'deco':
        # A thin frame with stepped corners and a sunburst fan at the top.
        draw.rectangle([56, 56, w - 56, h - 56], outline=style.line, width=2)
        for cx, cy, dx, dy in ((56, 56, 1, 1), (w - 56, 56, -1, 1), (56, h - 56, 1, -1), (w - 56, h - 56, -1, -1)):
            for step in (22, 44):
                draw.line([(cx + dx * step, cy + dy * step), (cx + dx * (step + 40), cy + dy * step)], fill=style.line, width=2)
                draw.line([(cx + dx * step, cy + dy * step), (cx + dx * step, cy + dy * (step + 40))], fill=style.line, width=2)
        cx, base = w // 2, 290
        for i in range(13):
            angle = math.pi + i / 12 * math.pi
            r = 150 if i % 2 == 0 else 118
            draw.line([(cx, base), (cx + math.cos(angle) * r, base + math.sin(angle) * r)], fill=style.line, width=3 if i % 2 == 0 else 2)
        draw.pieslice([cx - 46, base - 46, cx + 46, base + 46], 180, 360, fill=style.accent)
        return base + 60, h - 130
    if motif == 'mortarboard':
        # A school-colour band with a cap and tassel, and a gold rule under it.
        band = 230
        draw.rectangle([0, 0, w, band], fill=style.accent)
        draw.rectangle([0, band, w, band + 8], fill=style.line)
        cx, cy = w // 2, 112
        draw.polygon([(cx, cy - 46), (cx + 110, cy), (cx, cy + 46), (cx - 110, cy)], fill=style.bg)
        draw.polygon([(cx - 62, cy + 22), (cx + 62, cy + 22), (cx + 62, cy + 62), (cx - 62, cy + 62)], fill=style.bg)
        draw.line([(cx, cy), (cx + 86, cy + 14), (cx + 86, cy + 78)], fill=style.line, width=5)
        draw.ellipse([cx + 78, cy + 74, cx + 94, cy + 90], fill=style.line)
        draw.rectangle([56, h - 64, w - 56, h - 60], fill=style.line)
        return band + 70, h - 130
    if motif == 'balloons':
        # Bunting across the top and a few balloons down each side.
        flags = style.extra['flags']
        draw.line([(0, 40), (w // 2, 96), (w, 40)], fill=style.muted, width=2)
        for i in range(16):
            x = 20 + i * 76
            y = 40 + 56 * (1 - abs(x + 26 - w / 2) / (w / 2))
            draw.polygon([(x, y), (x + 54, y), (x + 27, y + 62)], fill=flags[i % 4])
        for k, (cx, cy, r) in enumerate(((90, 340, 52), (150, 470, 40), (w - 90, 360, 52), (w - 150, 490, 40))):
            colour = flags[(k + 1) % 4]
            draw.line([(cx, cy + r * 1.2), (cx + 8, cy + r * 3.2)], fill=style.muted, width=2)
            draw.ellipse([cx - r, cy - r * 1.2, cx + r, cy + r * 1.2], fill=colour)
            draw.polygon([(cx - 8, cy + r * 1.2 + 8), (cx + 8, cy + r * 1.2 + 8), (cx, cy + r * 1.2 - 4)], fill=colour)
        return 220, h - 130
    if motif == 'gilded':
        # A double gold frame with a diamond at each corner.
        draw.rectangle([50, 50, w - 50, h - 50], outline=style.line, width=3)
        draw.rectangle([72, 72, w - 72, h - 72], outline=style.line, width=1)
        for cx, cy in ((50, 50), (w - 50, 50), (50, h - 50), (w - 50, h - 50)):
            draw.polygon([(cx, cy - 18), (cx + 18, cy), (cx, cy + 18), (cx - 18, cy)], fill=style.accent)
        return 150, h - 140
    if motif == 'calabash':
        # Carved calabash bands top and bottom, with a row of kola nuts.
        band = 64
        for band_top in (0, h - band):
            draw.rectangle([0, band_top, w, band_top + band], fill=style.accent)
            step = 40
            for i in range(-step, w + step, step):
                draw.polygon([(i, band_top + band - 10), (i + step // 2, band_top + 12), (i + step, band_top + band - 10)],
                             outline=style.extra['gold'], width=3)
        cx = w // 2
        for dx in (-70, 0, 70):
            y = band + 46
            draw.ellipse([cx + dx - 22, y - 15, cx + dx + 22, y + 15], fill=style.extra['kola'])
            draw.line([cx + dx, y - 13, cx + dx, y + 13], fill=style.bg, width=2)
        return band + 110, h - band - 60
    if motif == 'sparkle':
        rng = random.Random(3)
        for _ in range(60):
            x, y = rng.randrange(w), rng.randrange(h)
            if 120 < x < w - 120 and 120 < y < h - 120:
                continue
            r = rng.randrange(2, 6)
            draw.ellipse([x - r, y - r, x + r, y + r], fill=style.accent)
        draw.rectangle([56, 56, w - 56, h - 56], outline=style.line, width=2)
        return 140, h - 130
    # 'frame'
    draw.rectangle([56, 56, w - 56, h - 56], outline=style.line, width=3)
    return 140, h - 130


# ── the card ──────────────────────────────────────────────────────────────


def _date_line(event) -> str:
    from django.utils.dateparse import parse_date, parse_time

    date = parse_date(event.date) if isinstance(event.date, str) else event.date
    if not date:
        return ''
    text = f'{date:%A} {date.day} {date:%B %Y}'
    start = parse_time(event.start_time) if isinstance(event.start_time, str) else event.start_time
    if start:
        hour = start.strftime('%I').lstrip('0') or '12'
        text += f' · {hour}:{start:%M} {"am" if start.hour < 12 else "pm"}'
    return text


def _guest_details(invitation) -> str:
    parts = []
    table = invitation.table_number or invitation.seat_number
    if table:
        parts.append(f'Table {table}')
    if invitation.tag:
        parts.append(invitation.tag)
    if invitation.party_size and invitation.party_size > 1:
        parts.append(f'Admits {invitation.party_size}')
    return '  ·  '.join(printable(p) for p in parts)


def _qr(invitation, size: int) -> Image.Image | None:
    if not invitation.qr_code:
        return None
    try:
        image = invitation._open_storage_image(invitation.qr_code).convert('RGB')
    except Exception:
        return None
    return image.resize((size, size), Image.NEAREST)


def _brand(invitation):
    profile = getattr(getattr(invitation.event, 'owner', None), 'profile', None)
    if profile and profile.uses_event_branding():
        return profile
    return None


def render_card(invitation, *, show_watermark: bool) -> Image.Image:
    """The guest's card at print size (CARD_WIDTH x CARD_HEIGHT), RGB."""
    event = invitation.event
    theme_data = event.theme_data if isinstance(event.theme_data, dict) else {}
    style = style_for(event.theme, str(theme_data.get('colourway') or ''))
    image = Image.new('RGB', (CARD_WIDTH, CARD_HEIGHT), style.bg)
    canvas = Canvas(image, style)
    top, bottom = _motif(canvas)
    footer_space = 130 if (show_watermark or _brand(invitation)) else 40
    space_top = 330 if style.motif == 'double' else top
    space = bottom - footer_space - space_top

    # Measure first, shrinking until the column fits, then draw it centred.
    canvas.dry = True
    for scale in (1.0, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6):
        canvas.scale = scale
        qr = _qr(invitation, round(QR_SIZE * scale))
        canvas.y = 0
        _content(canvas, invitation, qr)
        height = canvas.y
        if height <= space:
            break
    canvas.dry = False
    if style.motif == 'double':
        canvas.y = top
        canvas.label(style.kicker, 30, '#FAF6EE')
    canvas.y = space_top + max(0, (space - height) / 2)
    _content(canvas, invitation, qr)

    _footer(canvas, invitation, bottom, show_watermark)
    return image


QR_SIZE = 470


def _jubilee_line(theme_data: dict) -> str:
    """'70' and 'Birthday' → '70th Birthday'. Matches the web theme's ordinal."""
    digits = ''.join(ch for ch in str(theme_data.get('age') or '') if ch.isdigit())
    milestone = str(theme_data.get('milestone') or '').strip() or 'Birthday'
    if not digits:
        return ''
    n = int(digits)
    suffix = 'th' if 11 <= n % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')
    return printable(f'{n}{suffix} {milestone}')


def _content(canvas: Canvas, invitation, qr) -> None:
    event, style = invitation.event, canvas.style
    theme_data = event.theme_data or {}

    def k(value):
        return round(value * canvas.scale)

    if style.motif != 'double':  # thanksgiving puts its kicker in the navy band
        canvas.label(style.kicker, k(30), style.accent)
        canvas.y += k(24)

    canvas.block(event.name, style.display, style.display_weight, k(150), k(64), style.ink, max_lines=3)
    if event.theme == 'remembrance' and theme_data.get('years'):
        canvas.y += k(8)
        canvas.block(theme_data['years'], 'Newsreader-Italic.ttf', 400, k(54), k(34), style.muted, max_lines=1)
    if event.theme == 'gala' and str(theme_data.get('dressCode') or '').strip():
        canvas.y += k(18)
        canvas.label(str(theme_data['dressCode']), k(26), style.accent)
    if event.theme == 'graduation':
        year = str(theme_data.get('classOf') or '').strip()
        degree = str(theme_data.get('degree') or '').strip()
        line = '  ·  '.join(p for p in (f'Class of {year}' if year else '', degree) if p)
        if line:
            canvas.y += k(10)
            canvas.block(line, 'Newsreader-Italic.ttf', 400, k(46), k(30), style.accent, max_lines=2, width_ratio=0.8)
    if event.theme == 'kids':
        turning = ''.join(ch for ch in str(theme_data.get('age') or '') if ch.isdigit())[:2]
        if turning:
            canvas.y += k(10)
            canvas.block(f'is turning {turning}!', style.display, 800, k(64), k(36), style.accent, max_lines=1)
    if event.theme == 'jubilee':
        milestone = _jubilee_line(theme_data)
        if milestone:
            canvas.y += k(8)
            canvas.block(milestone, 'Newsreader-Italic.ttf', 400, k(58), k(34), style.accent, max_lines=1)

    canvas.rule(style.line, gap=k(40))
    canvas.label(_date_line(event), k(28), style.ink, weight=500)
    venue = event.venue_name or event.venue_address
    if venue:
        canvas.y += k(6)
        canvas.block(venue, style.display, 400, k(44), k(30), style.muted, max_lines=2, width_ratio=0.74)

    # Guest pass
    canvas.y += k(64)
    canvas.label(style.guest_label, k(26), style.muted)
    canvas.y += k(8)
    canvas.block(invitation.name, style.display, max(style.display_weight, 500), k(104), k(52), style.ink, max_lines=2)
    details = _guest_details(invitation)
    if details:
        canvas.y += k(10)
        canvas.label(details, k(24), style.accent, weight=600)

    if qr:
        pad = k(24)
        canvas.y += k(40) + pad
        if not canvas.dry:
            x = (CARD_WIDTH - qr.width) // 2
            canvas.draw.rectangle(
                [x - pad, canvas.y - pad, x + qr.width + pad, canvas.y + qr.height + pad], fill='#FFFFFF',
            )
            canvas.image.paste(qr, (x, int(canvas.y)))
        canvas.y += qr.height + pad + k(26)
        canvas.label('Show this at the gate', k(24), style.muted)


def _footer(canvas: Canvas, invitation, bottom: int, show_watermark: bool) -> None:
    style = canvas.style
    brand = _brand(invitation)
    y = bottom - 40
    if brand:
        name = printable(brand.brand_name)
        logo = None
        if brand.brand_logo:
            try:
                logo = invitation._open_storage_image(brand.brand_logo).convert('RGBA')
                logo.thumbnail((56, 56))
            except Exception:
                logo = None
        typeface = font(style.label, 22, 600)
        text_w = _text_width(canvas.draw, name, typeface) if name else 0
        total = text_w + (logo.width + (14 if name else 0) if logo else 0)
        x = (canvas.width - total) / 2
        row_y = y - (60 if show_watermark else 20)
        if logo:
            canvas.image.paste(logo, (int(x), int(row_y - logo.height / 2 + 12)), logo)
            x += logo.width + 14
        if name:
            canvas.draw.text((x, row_y), name, font=typeface, fill=style.ink)
    if show_watermark:
        canvas.y = y
        canvas.label('Made with bidden', 22, style.muted, weight=500)


def share_image(card: Image.Image) -> Image.Image:
    """The card scaled for WhatsApp and downloads."""
    height = round(card.height * SHARE_WIDTH / card.width)
    return card.resize((SHARE_WIDTH, height), Image.LANCZOS)
