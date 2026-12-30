import type { SignupSources as Sources } from '@/lib/api';

/** The aim: one new host in five comes from a guest page (workplan phase C). */
const TARGET_PERCENT = 20;

export default function SignupSources({ data }: { data: Sources }) {
  const tested = data.places.filter((p) => p.wordings.length > 0);
  return (
    <section className="mt-4 rounded-lg border border-gray-200 bg-white p-4 sm:p-6 lg:mt-6" aria-labelledby="signup-sources">
      <h2 id="signup-sources" className="text-sm font-semibold text-gray-700">
        New hosts from guest pages — last {data.days} days
      </h2>
      <p className="mt-2 text-2xl font-bold text-gray-900">
        {data.from_guest_pages} of {data.new_hosts}
        <span className="ml-2 text-sm font-medium text-gray-500">
          {data.share_percent}% (aim: {TARGET_PERCENT}%)
        </span>
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
        {data.places.map((p) => (
          <li key={p.place}>{p.label}: <strong className="text-gray-900">{p.signups}</strong></li>
        ))}
        <li>From another host&apos;s link: <strong className="text-gray-900">{data.from_referrals}</strong></li>
      </ul>

      <h3 className="mt-6 text-sm font-semibold text-gray-700">Which wording works better?</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="py-2 pr-4 font-medium">Where</th>
              <th className="py-2 pr-4 font-medium">Wording</th>
              <th className="py-2 pr-4 text-right font-medium">Seen</th>
              <th className="py-2 pr-4 text-right font-medium">Tapped</th>
              <th className="py-2 pr-4 text-right font-medium">Signed up</th>
              <th className="py-2 text-right font-medium">Signed up / seen</th>
            </tr>
          </thead>
          <tbody>
            {tested.flatMap((p) => p.wordings.map((w) => (
              <tr key={`${p.place}-${w.wording}`} className="border-t border-gray-100">
                <td className="py-2 pr-4 text-gray-700">{p.label}</td>
                <td className="py-2 pr-4 font-medium uppercase text-gray-900">{w.wording}</td>
                <td className="py-2 pr-4 text-right">{w.shown}</td>
                <td className="py-2 pr-4 text-right">{w.tapped}</td>
                <td className="py-2 pr-4 text-right">{w.signups}</td>
                <td className="py-2 text-right font-medium">{w.signup_rate}%</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        Small numbers swing a lot. Wait for about 1,000 views of each wording before picking one.
      </p>
    </section>
  );
}
