export default function HomePage() {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Every enquiry reaches three providers, or it is written down why it could not.</h1>
          <p className="lede">
            Prowider collects service enquiries from customers and distributes each one automatically,
            following the rule for that service, the monthly quota of ten leads per provider and a
            rotation that survives a restart.
          </p>
        </div>
      </div>

      <div className="entries">
        <a className="entry" href="/request-service">
          <span className="entry-name">Request a service</span>
          <span className="entry-note">
            The customer form: name, mobile, city, service and what they need. The same number may
            enquire about a different service, but only once per service.
          </span>
          <span className="entry-go">Open the form</span>
        </a>
        <a className="entry" href="/dashboard">
          <span className="entry-name">Provider dashboard</span>
          <span className="entry-note">
            All eight providers with their quota for the month, the leads each one holds and the full
            enquiry ledger. New leads arrive over server-sent events.
          </span>
          <span className="entry-go">Sign in</span>
        </a>
        <a className="entry" href="/test-tools">
          <span className="entry-name">Test tools</span>
          <span className="entry-note">
            Reviewer only: bulk lead generation, payment webhooks, duplicate and invalid signatures,
            quota view, and the retries for parked leads and failed notifications.
          </span>
          <span className="entry-go">Admin sign in</span>
        </a>
      </div>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Allocation rules</h2>
          <span className="note">allocation_rules, one row per service</span>
        </div>
        <div className="table-scroll">
          <table className="rule-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Always goes to</th>
                <th>Remaining seats</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Service 1</td>
                <td>Provider 1</td>
                <td>two of Providers 2, 3, 4, in rotation</td>
              </tr>
              <tr>
                <td>Service 2</td>
                <td>Provider 5</td>
                <td>two of Providers 6, 7, 8, in rotation</td>
              </tr>
              <tr>
                <td>Service 3</td>
                <td>Providers 1 and 4</td>
                <td>one of Providers 2, 3, 5, 6, 7, 8, in rotation</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 14 }}>
          If a mandatory provider is inactive or has used all ten leads, the enquiry is not quietly
          handed to somebody else. It is saved as <code>pending_allocation</code> with the reason
          written next to it, and the retry in the test tools releases it once the provider is available
          again.
        </p>
      </section>
    </>
  );
}
