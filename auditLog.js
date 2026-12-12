// auditLog.js — shared audit log module
// Requires: GATEWAY_URL, DOMAIN, fetchSheet, escapeHtml, fmtTime to be defined in host page
// Each page should include: <meta name="smmc-domain" content="members">
// Valid values: any DOMAIN key, or "all" for no default filter.

const AuditLog = {
    entries: [],
    domainFilter: 'all',
    limit: 300,                       // page size; "Load older" fetches the next page (90 days live, then archive)
    next: null,

    init() {
        const meta        = document.querySelector('meta[name="smmc-domain"]');
        const domain      = meta?.content?.toLowerCase() || 'all';
        const label       = domain === 'all' ? 'All' : domain.charAt(0).toUpperCase() + domain.slice(1);

        this.domainFilter  = domain;
        this.primaryDomain = domain;
        document.getElementById('auditFilterMembers').textContent = label;
        document.getElementById('auditSearch').addEventListener('input', () => this.render());
        document.getElementById('refreshLogBtn').addEventListener('click', () => this.load());
        document.getElementById('auditOlderBtn').addEventListener('click', () => this.load(true));
        ['auditFrom', 'auditTo'].forEach(id => document.getElementById(id).addEventListener('change', () => this.load()));
        document.getElementById('auditFilterMembers').addEventListener('click', () => this.setFilter(this.primaryDomain));
        const ddWrap = this._buildDomainDropdown();
        document.getElementById('auditFilterAll').replaceWith(ddWrap);
        this.load();
    },

    setFilter(filter) {
        this.domainFilter = filter === 'all' ? 'all' : filter;
        document.getElementById('auditFilterMembers').classList.toggle('active', filter === this.primaryDomain);
        const dd = document.getElementById('auditFilterAllBtn');
        if (dd) dd.classList.toggle('active', filter !== this.primaryDomain);
        this.load();                  // filtered on the gateway, so quiet domains still fill a page
    },

    _buildDomainDropdown() {
        const allDomains = Object.keys(DOMAIN).filter(k => this.primaryDomain === 'all' || k !== this.primaryDomain);
        const wrapper = document.createElement('div');
        wrapper.className = 'audit-dropdown-wrap';
        wrapper.style.cssText = 'position:relative;display:inline-block;';
        wrapper.innerHTML = `
            <button id="auditFilterAllBtn">All ▾</button>
            <div id="auditDomainMenu" style="display:none;position:absolute;top:100%;left:0;z-index:100;
                background:var(--ocean-mid);border:1px solid var(--glass-border);border-radius:6px;min-width:120px;padding:4px 0;margin-top:2px;">
                <div class="audit-domain-item" style="padding:6px 12px;cursor:pointer;font-size:12px;">All</div>
                ${allDomains.map(k => `
                <div class="audit-domain-item" data-domain="${k}"
                    style="padding:6px 12px;cursor:pointer;font-size:12px;text-transform:capitalize;">${k}</div>
                `).join('')}
            </div>`;

        wrapper.querySelector('#auditFilterAllBtn').addEventListener('click', (e) => {
            e.stopPropagation();
            this._toggleDropdown();
        });
        wrapper.querySelector('#auditDomainMenu').addEventListener('click', (e) => {
            e.stopPropagation();
        });

        wrapper.querySelector('.audit-domain-item').addEventListener('click', () => {
            this.setFilter('all');
            this._toggleDropdown();
        });

        wrapper.querySelectorAll('.audit-domain-item[data-domain]').forEach(el => {
            el.addEventListener('click', () => {
                this.setFilter(el.dataset.domain);
                this._toggleDropdown();
            });
        });

        // Close on outside click
        document.addEventListener('click', () => {
            const menu = document.getElementById('auditDomainMenu');
            if (menu) menu.style.display = 'none';
        });

        return wrapper;
    },

    _toggleDropdown() {
        const menu = document.getElementById('auditDomainMenu');
        if (menu) menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    },

    async load(older = false) {
        const btn = document.getElementById('auditOlderBtn');
        try {
            const page = await fetchAuditPage({
                limit:        this.limit,
                filterDomain: this.domainFilter === 'all' ? '' : this.domainFilter,
                from:         document.getElementById('auditFrom').value,
                to:           document.getElementById('auditTo').value,
                offset:       older ? this.next : 0
            });
            const rows = page.values.map(r => {
                const user = String(r["User"] || "");
                const sid  = r["SessionID"] || (user.match(/\[([^\]]+)\]\s*$/) || [])[1] || "";
                return {
                    hexCode:    r["HexCode"]   || "",
                    timestamp:  r["Timestamp"] || "",
                    memberName: user.replace(/\s*\[[^\]]+\]\s*$/, ""),
                    email:      r["Email"]     || "",
                    sessionId:  sid,
                    action:     r["Action"]    || "",
                    domain:     r["Domain"]    || "",
                    sheet:      r["Sheet"]     || "",
                    field:      r["Detail"]    || "",
                    before:     r["Old Value"] || "",
                    after:      r["New Value"] || "",
                    success:    r["Success"]   || ""
                };
            }).reverse();
            this.entries = older ? this.entries.concat(rows) : rows;
            this.next = page.next;
            btn.style.display = this.next != null ? '' : 'none';
            this.render();
        } catch (err) {
            if (older) { btn.textContent = 'Load older (failed, retry)'; return; }
            document.getElementById('auditBody').innerHTML = '';
            document.getElementById('auditEmpty').style.display = 'block';
            document.getElementById('auditEmpty').textContent = 'Error loading audit log: ' + err.message;
        }
        btn.textContent = 'Load older';
    },

    // Page views for one session (admins only; others get the gateway's refusal as a message).
    async showSession(sid) {
        let ov = document.getElementById('auditSessionModal');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'auditSessionModal';
            ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:1000;display:flex;align-items:center;justify-content:center;';
            ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
            document.body.appendChild(ov);
        }
        const box = c => `<div class="panel" style="max-width:520px;width:92%;max-height:70vh;overflow:auto;padding:16px;">
            <h3 style="margin:0 0 10px;">Session ${escapeHtml(sid)}</h3>${c}</div>`;
        ov.innerHTML = box('<span class="spinner"></span> Loading page views…');
        try {
            const res = await apiGet("getSessionPageViews", { sessionId: sid });
            const v = res.values || [];
            ov.innerHTML = box(v.length ? `<table class="log-table"><thead><tr><th>Time</th><th>Page</th><th>User</th></tr></thead><tbody>${
                v.map(x => `<tr><td style="white-space:nowrap;">${fmtTime(x.Timestamp)}</td><td>${escapeHtml(x.Page)}</td><td>${escapeHtml(x.Email)}</td></tr>`).join('')
            }</tbody></table>` : '<p>No page views recorded for this session.</p>');
        } catch (err) {
            ov.innerHTML = box(`<p>${escapeHtml(err.message)}</p>`);
        }
    },

    render() {
        const q = document.getElementById('auditSearch').value.trim().toLowerCase();
        let entries = this.entries;

        if (this.domainFilter !== 'all') {
            entries = entries.filter(e => String(e.domain || '').toLowerCase() === String(this.domainFilter).toLowerCase());
        }
        if (q) {
            entries = entries.filter(e =>
                ['memberName','action','hexCode','domain','sheet','field','before','after']
                .some(k => String(e[k] || '').toLowerCase().includes(q))
            );
        }

        document.getElementById('auditBody').innerHTML = entries.map((e, i) => {
            const isError = String(e.success || '').toLowerCase() === 'failed'
                         || String(e.after || '').startsWith('ERROR:');
            const uid = `al${i}`;
            return `
            <tr class="${isError ? 'audit-error' : ''}">
                <td style="white-space:nowrap;">${fmtTime(e.timestamp)}</td>
                <td>${escapeHtml(e.memberName)}${e.sessionId ? `<br><a href="#" style="font-size:10px;color:var(--foam-dim);"
                    onclick="event.preventDefault();AuditLog.showSession('${escapeHtml(e.sessionId)}')">session ${escapeHtml(e.sessionId)}</a>` : ''}</td>
                <td style="font-size:11px;color:var(--foam-dim);">${escapeHtml(e.domain)}</td>
                <td style="font-size:11px;color:var(--foam-dim);">${escapeHtml(e.sheet)}</td>
                <td>${escapeHtml(e.action)}</td>
                <td style="font-size:11px;font-family:monospace;color:var(--foam-dim);">${escapeHtml(e.hexCode)}</td>
                <td>${escapeHtml(e.field)}</td>
                <!-- Pass the full entry object 'e' here instead of just before/after -->
                <td>${this._valTabs(e, isError, uid)}</td>
                <td><span class="badge ${isError ? 'badge-expired' : 'badge-full'}">${isError ? 'Fail' : 'OK'}</span></td>
            </tr>`;
        }).join('');
        document.getElementById('auditEmpty').style.display = entries.length ? 'none' : 'block';
    },

    _valTabs(e, isError, uid) {
        const bSafe = escapeHtml(e.before);
        const aSafe = escapeHtml(e.after);
        
        // Inject a view button for Appended records containing JSON
        let viewBtn = '';
        const isAppend = e.action.toLowerCase().includes('append') && String(e.after).trim().startsWith('{');
        const isDelete = e.action.toLowerCase().includes('delete') && String(e.before).trim().startsWith('{');

        if (isAppend || isDelete) {
            const encodedData = encodeURIComponent(isAppend ? e.after : e.before);
            viewBtn = `
                <div style="margin-top: 8px;">
                    <button class="btn btn-ghost" style="padding: 4px 10px; font-size: 11px;" 
                        onclick="viewRecordModal('${escapeHtml(e.domain)}', '${escapeHtml(e.sheet)}', '${encodedData}')">
                        View Record
                    </button>
                </div>`;
        }

        if (isAppend || isDelete) {
            return viewBtn;
        }

        return `
        <div class="val-tabs">
            <div class="val-tab-btns">
                <button class="active" onclick="AuditLog._switchTab('${uid}','before',this)">Before</button>
                <button onclick="AuditLog._switchTab('${uid}','after',this)">After</button>
            </div>
            <div class="val-content" id="val-${uid}">${bSafe || '<span style="opacity:.4">—</span>'}</div>
            <div class="val-content" id="val-${uid}-after" style="display:none;">
                ${isError ? `<span class="val-error">${aSafe}</span>` : (aSafe || '<span style="opacity:.4">—</span>')}
            </div>
        </div>`;
    },

    _switchTab(uid, tab, btn) {
        btn.closest('.val-tab-btns').querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`val-${uid}`).style.display          = tab === 'before' ? '' : 'none';
        document.getElementById(`val-${uid}-after`).style.display    = tab === 'after'  ? '' : 'none';
    }
};
window.AuditLog = AuditLog;