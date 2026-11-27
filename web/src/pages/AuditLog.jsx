import { useState } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../format';
import { Badge, ErrorAlert, Loading, Pager, useAsync } from '../components/ui';

export default function AuditLog() {
  const [filters, setFilters] = useState({ q: '', entity: '' });
  const [page, setPage] = useState(1);
  const { data, loading, error } = useAsync(() => api('/admin/audit-logs', { query: { ...filters, page } }), [filters, page]);
  const set = (k) => (e) => { setPage(1); setFilters({ ...filters, [k]: e.target.value }); };

  return (
    <>
      <div className="page-head">
        <div><h1>Audit log</h1><p>Every sign-in and every change to bookings, expenses, rooms, users and settings.</p></div>
      </div>
      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <input className="input" placeholder="Action or record ID…" value={filters.q} onChange={set('q')} />
            <select className="input" value={filters.entity} onChange={set('entity')}>
              <option value="">All records</option>
              {['booking', 'expense', 'room', 'user', 'inquiry', 'role', 'settings'].map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
        </div>
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : data && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Details</th><th>IP</th></tr></thead>
                <tbody>
                  {data.data.map((a) => (
                    <tr key={a.id}>
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.created_at)}</td>
                      <td>{a.user_name || <span className="muted">System</span>}</td>
                      <td><Badge tone={/delete|cancel|deactivate/.test(a.action) ? 'red' : 'purple'}>{a.action}</Badge></td>
                      <td className="small">{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                      <td className="small muted" style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.details ? JSON.stringify(a.details) : ''}
                      </td>
                      <td className="small muted">{a.ip_address}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
