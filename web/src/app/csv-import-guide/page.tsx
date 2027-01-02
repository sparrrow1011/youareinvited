import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { GUIDE_CARDS } from '@/app/support/content';
import { createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'CSV Import Guide',
  description: 'How to import a guest list into bidden from a spreadsheet: the columns, the steps, and the mistakes to avoid.',
  path: '/csv-import-guide',
});

const csvGuide = GUIDE_CARDS.find((guide) => guide.id === 'csv-guide');

const REQUIRED_COLUMNS = ['name', 'seat_number', 'tag'] as const;

const SAMPLE_ROWS = [
  ['Amara Okafor', 'Table 4', 'Family'],
  ['Daniel Mensah', 'Table 4', 'Family'],
  ['Hannah Lucas', 'Table 2', 'VIP'],
] as const;

// What the importer reads (backend bulk_import). Headings can be in any order and any case.
const COLUMNS = [
  { name: 'name', need: 'Needed', note: 'The guest’s name, as it should appear on the invitation. A row without one is skipped.' },
  { name: 'seat_number', need: 'Needed', note: 'A table or seat, like Table 4 or A-12. Keep the heading even if you leave the cells empty.' },
  { name: 'tag', need: 'Needed', note: 'A group such as VIP, Family or Friends. Keep the heading even if you leave the cells empty.' },
  { name: 'phone_number', need: 'Optional', note: 'For sending by WhatsApp or SMS. 0803\u00a0123\u00a04567 and +234\u00a0803\u00a0123\u00a04567 both work. A number that isn’t real is left out, and the guest is still added.' },
  { name: 'party_size', need: 'Optional', note: 'How many people the invitation lets in, from 1 to 50. Leave it empty for 1.' },
] as const;

const COMMON_MISTAKES = [
  'Renaming the headings, or using other names like seat or category instead of seat_number and tag.',
  'Leaving the name empty: that row is skipped.',
  'Saving as XLSX or Numbers instead of plain CSV.',
  'Writing a party size of 0, or more than 50: it is read as 1.',
] as const;

export default function CsvImportGuidePage() {
  if (!csvGuide) {
    throw new Error('CSV guide content is missing.');
  }

  return (
    <PageShell>
      <PageHead
        ghost="CSV"
        label="CSV import guide"
        title={
          <>
            Your whole list,
            <br />
            <em>in one go.</em>
          </>
        }
        lead="Importing a spreadsheet is the quickest way to get real guests into an event. Start from the template, keep its headings, and bidden does the rest."
        primary={{ href: '/guest-import-template.csv', label: 'Download the template', download: true }}
        secondary={{ href: '/support', label: 'Visit support' }}
        art={
          <div className="fx-card" aria-label="A sample guest list with the three required columns">
            <p className="fx-lbl">guests.csv</p>
            <table className="fx-sheet">
              <thead>
                <tr>
                  {REQUIRED_COLUMNS.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SAMPLE_ROWS.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell) => (
                      <td key={cell}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
      />

      <section className="fx-sec" aria-labelledby="csv-cols">
        <SectionHead
          id="csv-cols"
          label="The columns"
          title={
            <>
              Three you need,
              <br />
              <em>two you can add.</em>
            </>
          }
          body="One guest per row, with these headings in the first row. They can be in any order, and other columns are ignored."
        />
        <ul className="fx-notes fx-sec-bd" style={{ ['--cols' as string]: 2 }}>
          {COLUMNS.map((c) => (
            <li key={c.name}>
              <p style={{ marginTop: 0 }}>
                <code className="fx-code">{c.name}</code>
                <span className="fx-lbl" style={{ marginLeft: 10 }}>{c.need}</span>
              </p>
              <p>{c.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="fx-sec fx-sec-paper" aria-labelledby="csv-steps">
        <SectionHead
          id="csv-steps"
          label="Step by step"
          title={
            <>
              Do it once,
              <br />
              <em>then it’s easy.</em>
            </>
          }
        />
        <ol className="fx-steps fx-steps-plain fx-sec-bd">
          {csvGuide.steps.map((step) => (
            <li key={step}>
              <p>{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="fx-sec" aria-labelledby="csv-avoid">
        <SectionHead
          id="csv-avoid"
          label="Avoid these"
          title={
            <>
              Most failures are
              <br />
              <em>small formatting slips.</em>
            </>
          }
        />
        <ul className="fx-notes fx-notes-warn fx-sec-bd" style={{ ['--cols' as string]: 2 }}>
          {COMMON_MISTAKES.map((item) => (
            <li key={item}>
              <p style={{ marginTop: 0 }}>{item}</p>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
