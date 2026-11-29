window.MarketFlow = window.MarketFlow || {};

(function (MF) {
  async function openManualSaleModal(onCreated) {
    const { products } = await MF.apiFetch('/api/products?active=1');
    const inStock = products.filter((p) => p.quantity_available > 0);
    const items = [];

    const { content } = MF.openAppModal(`
      <div class="modal-header">
        <h5 class="modal-title"><i class="bi bi-journal-check me-2 text-success"></i>Record Confirmed Sale (Manual Entry)</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div id="manualSaleError" class="alert alert-danger py-2 px-3 d-none"></div>
        <div class="row g-2 mb-3 align-items-end">
          <div class="col-md-7">
            <label class="form-label fw-semibold">Select Product</label>
            <select id="msProductSelect" class="form-select">
              <option value="">Choose product...</option>
              ${inStock.map((p) => `<option value="${p.id}">${MF.escapeHtml(p.name)} — ${MF.formatMoney(p.selling_price)} (${p.quantity_available} avail.)</option>`).join('')}
            </select>
          </div>
          <div class="col-md-3">
            <label class="form-label fw-semibold">Qty</label>
            <input type="number" id="msQtyInput" class="form-control" min="1" step="1" value="1">
          </div>
          <div class="col-md-2 d-grid">
            <button type="button" id="msAddBtn" class="btn btn-outline-primary">Add</button>
          </div>
        </div>

        <div id="msItemsList" class="mb-3"></div>

        <div class="row g-2">
          <div class="col-sm-6">
            <label class="form-label fw-semibold">Payment Method</label>
            <select id="msMethodSelect" class="form-select">
              <option value="cash">Cash</option>
              <option value="transfer">Bank Transfer</option>
              <option value="card">Card (POS Terminal)</option>
            </select>
          </div>
          <div class="col-sm-6">
            <label class="form-label fw-semibold">Amount Paid</label>
            <input type="number" step="0.01" id="msAmountPaidInput" class="form-control" placeholder="Auto-filled for Card/Transfer">
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button>
        <button type="button" id="msSubmitBtn" class="btn btn-primary" disabled>Confirm &amp; Issue Receipt</button>
      </div>
    `, 'modal-lg');

    const prodSel = content.querySelector('#msProductSelect');
    const qtyIn = content.querySelector('#msQtyInput');
    const addBtn = content.querySelector('#msAddBtn');
    const listEl = content.querySelector('#msItemsList');
    const methodSel = content.querySelector('#msMethodSelect');
    const paidIn = content.querySelector('#msAmountPaidInput');
    const submitBtn = content.querySelector('#msSubmitBtn');
    const errBox = content.querySelector('#manualSaleError');

    function renderItems() {
      submitBtn.disabled = items.length === 0;
      if (items.length === 0) {
        listEl.innerHTML = '<div class="text-muted p-3 text-center border rounded-2">No products added yet.</div>';
        return;
      }
      const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
      const taxEnabled = Boolean(MF.state.settings?.tax_enabled);
      const taxRate = taxEnabled ? Number(MF.state.settings?.tax_rate || 0) : 0;
      const grand = MF.round2(subtotal + MF.round2(subtotal * (taxRate / 100)));
      if (!paidIn.value || Number(paidIn.value) < grand) {
        paidIn.value = grand.toFixed(2);
      }

      listEl.innerHTML = `
        <div class="border rounded-2 p-2">
          ${items.map((it, idx) => `
            <div class="d-flex justify-content-between align-items-center py-1 ${idx > 0 ? 'border-top' : ''}">
              <div><strong>${MF.escapeHtml(it.name)}</strong> × ${it.quantity}</div>
              <div class="d-flex align-items-center gap-2">
                <span>${MF.formatMoney(it.price * it.quantity)}</span>
                <button type="button" class="btn btn-sm btn-link text-danger p-0 ms-remove" data-id="${it.product_id}">Remove</button>
              </div>
            </div>
          `).join('')}
          <div class="border-top pt-2 mt-1 d-flex justify-content-between fw-bold">
            <span>Estimated Total (incl. ${taxRate}% tax)</span>
            <span>${MF.formatMoney(grand)}</span>
          </div>
        </div>
      `;
      listEl.querySelectorAll('.ms-remove').forEach((b) => {
        b.addEventListener('click', () => {
          const idx = items.findIndex((i) => i.product_id === Number(b.dataset.id));
          if (idx !== -1) items.splice(idx, 1);
          renderItems();
        });
      });
    }

    addBtn.addEventListener('click', () => {
      errBox.classList.add('d-none');
      const pid = Number(prodSel.value);
      const qty = Number(qtyIn.value);
      const prod = inStock.find((p) => p.id === pid);
      if (!prod) return;
      if (!Number.isInteger(qty) || qty <= 0 || qty > prod.quantity_available) {
        errBox.textContent = `Enter a valid quantity between 1 and ${prod.quantity_available}.`;
        errBox.classList.remove('d-none');
        return;
      }
      const existing = items.find((i) => i.product_id === pid);
      if (existing) {
        existing.quantity = Math.min(prod.quantity_available, existing.quantity + qty);
      } else {
        items.push({ product_id: pid, name: prod.name, price: prod.selling_price, quantity: qty });
      }
      prodSel.value = '';
      qtyIn.value = '1';
      renderItems();
    });

    submitBtn.addEventListener('click', async () => {
      errBox.classList.add('d-none');
      submitBtn.disabled = true;
      try {
        const res = await MF.apiFetch('/api/sales', {
          method: 'POST',
          body: JSON.stringify({
            items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
            payment_method: methodSel.value,
            amount_paid: methodSel.value === 'cash' ? Number(paidIn.value) : undefined,
            idempotency_key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          })
        });
        MF.closeAppModal();
        MF.showToast(`Confirmed sale ${res.sale.receipt_number} recorded!`, 'success');
        MF.showReceiptModal(res.sale, res.items, res.store);
        if (onCreated) onCreated();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('d-none');
        submitBtn.disabled = false;
      }
    });

    renderItems();
  }

  MF.views = MF.views || {};
  MF.views.sales = async function (container) {
    const isManagerOrAdmin = ['admin', 'manager'].includes(MF.state.user?.role_name);
    let staffList = [];
    if (isManagerOrAdmin) {
      try {
        const res = await MF.apiFetch('/api/users');
        staffList = res.users;
      } catch (_) {}
    }

    container.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <div class="text-muted" style="font-size: 13px;">Search past transactions or record a confirmed sale without a barcode scanner.</div>
        <button type="button" id="recordManualSaleBtn" class="btn btn-primary btn-sm">
          <i class="bi bi-plus-circle"></i> Record Confirmed Sale
        </button>
      </div>
      <div class="mf-card p-3 mb-3">
        <div class="row g-2 align-items-end">
          <div class="col-sm-6 col-md-3">
            <label class="form-label mb-1" style="font-size: 12px; font-weight: 600;">Receipt Number</label>
            <input type="search" id="salesReceiptFilter" class="form-control" placeholder="e.g. MF-2026...">
          </div>
          <div class="col-sm-6 col-md-2">
            <label class="form-label mb-1" style="font-size: 12px; font-weight: 600;">From Date</label>
            <input type="date" id="salesFromFilter" class="form-control">
          </div>
          <div class="col-sm-6 col-md-2">
            <label class="form-label mb-1" style="font-size: 12px; font-weight: 600;">To Date</label>
            <input type="date" id="salesToFilter" class="form-control">
          </div>
          <div class="col-sm-6 col-md-2">
            <label class="form-label mb-1" style="font-size: 12px; font-weight: 600;">Payment</label>
            <select id="salesMethodFilter" class="form-select">
              <option value="">All Methods</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="transfer">Transfer</option>
            </select>
          </div>
          ${isManagerOrAdmin ? `
            <div class="col-sm-6 col-md-3">
              <label class="form-label mb-1" style="font-size: 12px; font-weight: 600;">Cashier</label>
              <select id="salesCashierFilter" class="form-select">
                <option value="">All Staff</option>
                ${staffList.map((u) => `<option value="${u.id}">${MF.escapeHtml(u.full_name)}</option>`).join('')}
              </select>
            </div>
          ` : `
            <div class="col-sm-6 col-md-3">
              <div class="alert alert-info py-2 px-3 mb-0" style="font-size: 12px;">
                Showing your own cashier transactions only.
              </div>
            </div>
          `}
        </div>
      </div>

      <div class="mf-card overflow-hidden">
        <div class="table-responsive">
          <table class="table table-mf">
            <thead>
              <tr>
                <th>Receipt #</th>
                <th>Date &amp; Time</th>
                <th>Cashier</th>
                <th>Items</th>
                <th>Payment</th>
                <th>Grand Total</th>
                <th>Status</th>
                <th class="text-end">Actions</th>
              </tr>
            </thead>
            <tbody id="salesTableBody">
              <tr><td colspan="8" class="text-center py-4 text-muted">Loading transactions...</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;

    const receiptEl = document.getElementById('salesReceiptFilter');
    const fromEl = document.getElementById('salesFromFilter');
    const toEl = document.getElementById('salesToFilter');
    const methodEl = document.getElementById('salesMethodFilter');
    const cashierEl = document.getElementById('salesCashierFilter');
    const tbody = document.getElementById('salesTableBody');

    async function load() {
      const qs = new URLSearchParams();
      if (receiptEl.value.trim()) qs.set('receipt_number', receiptEl.value.trim());
      if (fromEl.value) qs.set('from', fromEl.value);
      if (toEl.value) qs.set('to', toEl.value);
      if (methodEl.value) qs.set('payment_method', methodEl.value);
      if (cashierEl && cashierEl.value) qs.set('cashier_id', cashierEl.value);

      const { sales } = await MF.apiFetch(`/api/sales?${qs.toString()}`);
      if (sales.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-muted">No matching sales transactions found.</td></tr>';
        return;
      }

      tbody.innerHTML = sales.map((s) => `
        <tr>
          <td class="fw-semibold"><code>${MF.escapeHtml(s.receipt_number)}</code></td>
          <td class="text-nowrap" style="font-size: 12px;">${MF.formatDateTime(s.created_at)}</td>
          <td>${MF.escapeHtml(s.cashier_name)}</td>
          <td>${s.item_count}</td>
          <td class="text-uppercase">${MF.escapeHtml(s.payment_method)}</td>
          <td class="fw-bold">${MF.formatMoney(s.grand_total)}</td>
          <td>
            ${s.status === 'voided'
              ? `<span class="badge-status badge-status-danger" title="${MF.escapeHtml(s.void_reason || '')}"><i class="bi bi-slash-circle"></i> Voided</span>`
              : '<span class="badge-status badge-status-success"><i class="bi bi-check-circle"></i> Completed</span>'}
          </td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-outline-primary view-sale-btn" data-id="${s.id}">
              <i class="bi bi-receipt"></i> Receipt
            </button>
            ${isManagerOrAdmin && s.status === 'completed' ? `
              <button type="button" class="btn btn-sm btn-outline-danger void-sale-btn" data-id="${s.id}" data-receipt="${MF.escapeHtml(s.receipt_number)}">
                <i class="bi bi-x-octagon"></i> Void
              </button>
            ` : ''}
          </td>
        </tr>
      `).join('');

      tbody.querySelectorAll('.view-sale-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const detail = await MF.apiFetch(`/api/sales/${btn.dataset.id}`);
            MF.showReceiptModal(detail.sale, detail.items, detail.store);
          } catch (err) {
            MF.showToast(err.message, 'danger');
          }
        });
      });

      tbody.querySelectorAll('.void-sale-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const result = await MF.confirmAction({
            title: `Void Sale ${btn.dataset.receipt}`,
            message: 'Voiding this sale will restore all sold item quantities back to inventory and log an audit entry.',
            confirmText: 'Void Sale & Restore Stock',
            variant: 'danger',
            requireReason: true,
            reasonLabel: 'Reason for Voiding *',
            reasonPlaceholder: 'e.g. Duplicate ring-up or customer cancellation'
          });
          if (!result.confirmed) return;
          try {
            await MF.apiFetch(`/api/sales/${btn.dataset.id}/void`, {
              method: 'POST',
              body: JSON.stringify({ reason: result.reason })
            });
            MF.showToast(`Sale ${btn.dataset.receipt} voided and stock restored`);
            load();
          } catch (err) {
            MF.showToast(err.message, 'danger');
          }
        });
      });
    }

    receiptEl.addEventListener('input', load);
    fromEl.addEventListener('change', load);
    toEl.addEventListener('change', load);
    methodEl.addEventListener('change', load);
    if (cashierEl) cashierEl.addEventListener('change', load);
    document.getElementById('recordManualSaleBtn').addEventListener('click', () => openManualSaleModal(load));

    await load();
  };
})(window.MarketFlow);
