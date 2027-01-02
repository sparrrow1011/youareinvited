import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { GUIDE_CARDS } from '@/app/support/content';
import { createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'CSV Import Guide',
  description: 'How to import a guest list into bidden from a spreadsheet: the three columns, the steps, and the mistakes to avoid.',
  path: '/csv-import-guide',
});

const csvGuide = GUIDE_CARDS.find((guide) => guide.id === 'csv-guide');

const REQUIRED_COLUMNS = ['name', 'seat_number', 'tag'] as const;

const SAMPLE_ROWS = [
  ['Amara Okafor', 'Table 4', 'Family'],
  ['Daniel Mensah', 'Table 4', 'Family'],
  ['Hannah Lucas', 'Table 2', 'VIP'],
] as const;

const COMMON_MISTAKES = [
  'Renaming the columns or changing their order from the template.',
  'Leaving blank rows in the sheet before saving it.',
  'Saving as XLSX or Numbers instead of plain CSV.',
  'Using other names, like seat or category, instead of seat_number and tag.',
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
        lead="Importing a spreadsheet is the quickest way to get real guests into an event. Keep the three columns exactly as they are and bidden does the rest."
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
              Three columns,
              <br />
              <em>nothing else.</em>
            </>
          }
          body="One guest per row, with these exact headings. Extra columns and spreadsheet formatting are the usual reasons an import fails."
        />
        <div className="fx-cols-row fx-sec-bd">
          {REQUIRED_COLUMNS.map((c) => (
            <code key={c} className="fx-code">
              {c}
            </code>
          ))}
        </div>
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
