"""
Printable invitation cards as a PDF (roadmap 2.5).

Two layouts:
- 'a5': one card per A5 page, for a print shop.
- 'a4': four cards per A4 sheet with cut marks, to print at home.

Pages are written one at a time as JPEG images, so memory stays flat
however many guests there are.
"""

from __future__ import annotations

import logging
from io import BytesIO
from typing import BinaryIO, Iterable

from PIL import Image, ImageDraw

from . import cards

logger = logging.getLogger(__name__)

MM = 72 / 25.4  # PDF points per millimetre
A5_PT = (148 * MM, 210 * MM)
A4_PT = (210 * MM, 297 * MM)
A4_PX = (1654, 2339)  # 200 dpi

LAYOUTS = ('a5', 'a4')


class JpegPdf:
    """A minimal PDF writer: each page is one full-bleed JPEG."""

    def __init__(self, out: BinaryIO):
        self.out = out
        self.position = 0
        self.offsets: dict[int, int] = {}
        self.pages: list[int] = []
        self.next_id = 3  # 1 = catalog, 2 = page tree (written last)
        self._write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')

    def _write(self, data: bytes) -> None:
        self.out.write(data)
        self.position += len(data)

    def _object(self, body: bytes, obj_id: int | None = None) -> int:
        if obj_id is None:
            obj_id = self.next_id
            self.next_id += 1
        self.offsets[obj_id] = self.position
        self._write(f'{obj_id} 0 obj\n'.encode() + body + b'\nendobj\n')
        return obj_id

    def add_page(self, image: Image.Image, size_pt: tuple[float, float]) -> None:
        buffer = BytesIO()
        image.convert('RGB').save(buffer, format='JPEG', quality=90, optimize=True)
        jpeg = buffer.getvalue()
        width_pt, height_pt = size_pt
        picture = self._object(
            (
                f'<< /Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} '
                f'/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {len(jpeg)} >>\n'
                'stream\n'
            ).encode() + jpeg + b'\nendstream'
        )
        drawing = f'q {width_pt:.2f} 0 0 {height_pt:.2f} 0 0 cm /Im0 Do Q'.encode()
        contents = self._object(f'<< /Length {len(drawing)} >>\nstream\n'.encode() + drawing + b'\nendstream')
        page = self._object((
            f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width_pt:.2f} {height_pt:.2f}] '
            f'/Resources << /XObject << /Im0 {picture} 0 R >> >> /Contents {contents} 0 R >>'
        ).encode())
        self.pages.append(page)

    def close(self) -> None:
        kids = ' '.join(f'{page} 0 R' for page in self.pages)
        self._object(f'<< /Type /Pages /Kids [{kids}] /Count {len(self.pages)} >>'.encode(), obj_id=2)
        self._object(b'<< /Type /Catalog /Pages 2 0 R >>', obj_id=1)
        xref_at = self.position
        count = self.next_id
        lines = [f'xref\n0 {count}\n', '0000000000 65535 f \n']
        lines += [f'{self.offsets[i]:010d} 00000 n \n' for i in range(1, count)]
        self._write(''.join(lines).encode())
        self._write(f'trailer\n<< /Size {count} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n'.encode())


def _fit_on(page_size: tuple[int, int], card: Image.Image, background='#FFFFFF') -> Image.Image:
    """The card scaled to fit the page, centred."""
    page = Image.new('RGB', page_size, background)
    ratio = min(page_size[0] / card.width, page_size[1] / card.height)
    scaled = card.resize((round(card.width * ratio), round(card.height * ratio)), Image.LANCZOS)
    page.paste(scaled, ((page_size[0] - scaled.width) // 2, (page_size[1] - scaled.height) // 2))
    return page


def _a4_sheet(batch: list[Image.Image]) -> Image.Image:
    """Up to four cards on one A4 sheet, with cut marks at every card corner."""
    sheet = Image.new('RGB', A4_PX, '#FFFFFF')
    draw = ImageDraw.Draw(sheet)
    margin = 90  # about 11 mm, inside most printers' margins
    gap = 70
    cell_w = (A4_PX[0] - 2 * margin - gap) // 2
    cell_h = (A4_PX[1] - 2 * margin - gap) // 2
    # Keep the card's own proportions inside the cell.
    ratio = min(cell_w / cards.CARD_WIDTH, cell_h / cards.CARD_HEIGHT)
    card_w, card_h = round(cards.CARD_WIDTH * ratio), round(cards.CARD_HEIGHT * ratio)
    for index, card in enumerate(batch):
        col, row = index % 2, index // 2
        x = margin + col * (cell_w + gap) + (cell_w - card_w) // 2
        y = margin + row * (cell_h + gap) + (cell_h - card_h) // 2
        fitted = _fit_on((card_w, card_h), card)
        sheet.paste(fitted, (x, y))
        _cut_marks(draw, x, y, card_w, card_h)
    return sheet


def _cut_marks(draw: ImageDraw.ImageDraw, x: int, y: int, w: int, h: int, length=26, offset=8) -> None:
    colour = '#9A9A9A'
    for cx, dx in ((x, -1), (x + w, 1)):
        for cy, dy in ((y, -1), (y + h, 1)):
            # horizontal and vertical ticks just outside each corner
            draw.line([(cx + dx * offset, cy), (cx + dx * (offset + length), cy)], fill=colour, width=2)
            draw.line([(cx, cy + dy * offset), (cx, cy + dy * (offset + length))], fill=colour, width=2)


def write_pdf(out: BinaryIO, card_images: Iterable[Image.Image], layout: str) -> int:
    """Write the cards to `out` as a PDF. Returns how many cards were written."""
    pdf = JpegPdf(out)
    count = 0
    if layout == 'a4':
        batch: list[Image.Image] = []
        for card in card_images:
            batch.append(card)
            count += 1
            if len(batch) == 4:
                pdf.add_page(_a4_sheet(batch), A4_PT)
                batch = []
        if batch:
            pdf.add_page(_a4_sheet(batch), A4_PT)
    else:
        for card in card_images:
            pdf.add_page(_fit_on((cards.CARD_WIDTH, cards.CARD_HEIGHT), card), A5_PT)
            count += 1
    pdf.close()
    return count


def card_for(invitation, *, show_watermark: bool) -> Image.Image:
    """The guest's card at print size: the host's artwork if uploaded, else the themed card."""
    if invitation.event.has_template():
        try:
            return invitation._generate_from_template(show_watermark)
        except (FileNotFoundError, OSError) as exc:
            logger.warning('Artwork unavailable for %s, printing the themed card: %s', invitation.id, exc)
    return cards.render_card(invitation, show_watermark=show_watermark)
