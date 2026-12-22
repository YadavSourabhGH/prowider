export default function HomePage() {
  return (
    <>
      <h1>Prowider</h1>
      <p className="lede">
        Customers send service enquiries. Each enquiry is stored once and distributed automatically to
        three eligible providers, following the allocation rules for that service, the monthly quota of
        ten leads per provider and a persistent rotation for the optional seats.
      </p>

      <div className="grid" style={{ marginBottom: 24 }}>
        <div className="panel">
          <h2>Send an enquiry</h2>
          <p className="muted small">
            The customer form. Name, mobile, city, service and requirement. The same mobile number can
            enquire about different services, but only once per service.
          </p>
          <a href="/request-service">Open the enquiry form</a>
        </div>
        <div className="panel">
          <h2>Provider dashboard</h2>
          <p className="muted small">
            All eight providers on one page with quota, leads received and search. Updates arrive over
            server-sent events, so a new lead appears without a refresh.
          </p>
          <a href="/dashboard">Open the dashboard</a>
        </div>
        <div className="panel">
          <h2>Test tools</h2>
          <p className="muted small">
            Protected page for the reviewer: bulk lead generation, payment webhooks, duplicate and
            invalid signatures, quota view, retries.
          </p>
          <a href="/test-tools">Open test tools</a>
        </div>
      </div>

      <div className="panel">
        <h2>How distribution works</h2>
        <table>
          <thead>
            <tr>
              <th>Service</th>
              <th>Mandatory</th>
              <th>Optional seats</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Service 1</td>
              <td>Provider 1</td>
              <td>two of Providers 2, 3, 4 (rotation)</td>
            </tr>
            <tr>
              <td>Service 2</td>
              <td>Provider 5</td>
              <td>two of Providers 6, 7, 8 (rotation)</td>
            </tr>
            <tr>
              <td>Service 3</td>
              <td>Providers 1 and 4</td>
              <td>one of Providers 2, 3, 5, 6, 7, 8 (rotation)</td>
            </tr>
          </tbody>
        </table>
        <p className="muted small" style={{ marginTop: 12 }}>
          If a mandatory provider is inactive or out of quota the lead is not handed to somebody else
          quietly. It is saved as <code>pending_allocation</code> with the reason, and can be retried
          once the provider is available again.
        </p>
      </div>
    </>
  );
}
