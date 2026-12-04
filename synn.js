document.addEventListener('DOMContentLoaded', () => {
	const SHIPPING_METHODS = {
		standard: { label: 'Standard', base: 6, freeOver: true, days: [3, 5] },
		express: { label: 'Express', base: 15, freeOver: false, days: [1, 2] }
	};
	// Demo tracking: an order moves to the next stage every 2 minutes.
	// Set this to a real duration (e.g. 24 * 60 * 60 * 1000) if you want slower, realistic tracking.
	const DEMO_STAGE_MS = 2 * 60 * 1000;
	const STAGES = ['Order placed', 'Processing', 'Shipped', 'Out for delivery', 'Delivered'];
	const ORDERS_KEY = 'thread-orders';
	let trackTimer = null;
	let lastOrder = null;
	const FREE_SHIPPING_OVER = 150;
	const STORAGE_KEY = 'thread-cart';

	const $ = id => document.getElementById(id);
	const money = n => '$' + n.toFixed(2);
	const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
	function el(tag, cls, text) {
		const node = document.createElement(tag);
		if (cls) node.className = cls;
		if (text !== undefined) node.textContent = text;
		return node;
	}

	const bagLink = $('bag-link');
	const overlay = $('overlay');
	const drawer = $('cart-drawer');
	const checkoutModal = $('checkout-modal');
	const infoModal = $('info-modal');
	const cartItemsEl = $('cart-items');
	const form = $('checkout-form');

	// ---------- Cart state ----------
	let cart = [];
	try { cart = JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch (e) { cart = []; }
	const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); } catch (e) {} };
	const count = () => cart.reduce((n, i) => n + i.qty, 0);
	const subtotal = () => cart.reduce((n, i) => n + i.price * i.qty, 0);
	const selectedMethod = () => (form.elements.shipping ? form.elements.shipping.value : 'standard');
	function shipCost(key) {
		const m = SHIPPING_METHODS[key];
		return m.freeOver && subtotal() >= FREE_SHIPPING_OVER ? 0 : m.base;
	}
	const shipping = () => (cart.length ? shipCost(selectedMethod()) : 0);

	function addBusinessDays(date, n) {
		const d = new Date(date);
		while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
		return d;
	}
	const fmtDate = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	function etaText(key, from = new Date()) {
		const [a, b] = SHIPPING_METHODS[key].days;
		return `Arrives ${fmtDate(addBusinessDays(from, a))} – ${fmtDate(addBusinessDays(from, b))}`;
	}

	// ---------- Toast ----------
	const toast = el('div', 'toast');
	toast.setAttribute('role', 'status');
	document.body.appendChild(toast);
	let toastTimer;
	function showToast(msg) {
		toast.textContent = msg;
		toast.classList.add('show');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
	}

	// ---------- Panels (drawer + modals) ----------
	function syncOverlay() {
		const open = drawer.classList.contains('open') || checkoutModal.classList.contains('open') || infoModal.classList.contains('open');
		overlay.classList.toggle('show', open);
	}
	function setOpen(node, open) {
		node.classList.toggle('open', open);
		node.setAttribute('aria-hidden', String(!open));
		syncOverlay();
	}
	const closeDrawer = () => setOpen(drawer, false);
	const closeCheckout = () => setOpen(checkoutModal, false);
	const closeInfo = () => { clearInterval(trackTimer); trackTimer = null; setOpen(infoModal, false); };
	const closeAll = () => { closeDrawer(); closeCheckout(); closeInfo(); };

	// ---------- Cart render ----------
	function render() {
		bagLink.textContent = `Bag (${count()})`;
		cartItemsEl.replaceChildren();
		if (!cart.length) cartItemsEl.appendChild(el('p', 'empty', 'Your bag is empty.'));

		cart.forEach(item => {
			const row = el('div', 'cart-item');
			let img;
			if (item.img) { img = el('img'); img.src = item.img; img.alt = item.name; }
			else { img = el('div', 'img-placeholder'); if (item.bg) img.style.background = item.bg; }

			const info = el('div', 'info');
			info.append(el('p', 'name', item.name), el('p', 'price', money(item.price)));

			const qty = el('div', 'qty');
			const minus = el('button', '', '−'); minus.type = 'button'; minus.setAttribute('aria-label', 'Decrease quantity');
			const plus = el('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', 'Increase quantity');
			minus.addEventListener('click', () => changeQty(item.id, -1));
			plus.addEventListener('click', () => changeQty(item.id, 1));
			qty.append(minus, el('span', '', String(item.qty)), plus);
			info.appendChild(qty);

			const remove = el('button', 'remove', 'Remove'); remove.type = 'button';
			remove.addEventListener('click', () => removeItem(item.id));

			row.append(img, info, remove);
			cartItemsEl.appendChild(row);
		});

		$('cart-subtotal').textContent = money(subtotal());
		$('checkout-btn').disabled = !cart.length;
	}

	function renderSummary() {
		const box = $('summary-items');
		box.replaceChildren();
		cart.forEach(item => {
			const row = el('div', 'row small');
			row.append(el('span', '', `${item.name} × ${item.qty}`), el('span', '', money(item.price * item.qty)));
			box.appendChild(row);
		});
		$('sum-subtotal').textContent = money(subtotal());
		$('sum-shipping').textContent = shipping() ? money(shipping()) : 'Free';
		$('sum-ship-label').textContent = `Shipping (${SHIPPING_METHODS[selectedMethod()].label})`;
		Object.keys(SHIPPING_METHODS).forEach(key => {
			$('price-' + key).textContent = shipCost(key) ? money(shipCost(key)) : 'Free';
			$('eta-' + key).textContent = etaText(key);
		});
		$('sum-total').textContent = money(subtotal() + shipping());
	}

	// ---------- Cart actions ----------
	function addItem(product) {
		const existing = cart.find(i => i.id === product.id);
		if (existing) existing.qty += 1; else cart.push({ ...product, qty: 1 });
		save(); render();
		showToast(`${product.name} added to bag`);
	}
	function changeQty(id, delta) {
		const item = cart.find(i => i.id === id);
		if (!item) return;
		item.qty += delta;
		if (item.qty <= 0) cart = cart.filter(i => i.id !== id);
		save(); render();
	}
	function removeItem(id) {
		cart = cart.filter(i => i.id !== id);
		save(); render();
	}
	function productData(card) {
		const name = card.querySelector('.product-name').textContent.trim();
		const img = card.querySelector('.product-image img');
		return {
			id: name.toLowerCase().replace(/\s+/g, '-'),
			name,
			price: parseFloat(card.querySelector('.price').textContent.replace(/[^0-9.]/g, '')),
			img: img ? img.src : '',
			bg: getComputedStyle(card.querySelector('.product-image')).backgroundColor
		};
	}

	const products = [...document.querySelectorAll('.product')];
	products.forEach(card => {
		card.querySelector('.add-btn').addEventListener('click', () => addItem(productData(card)));
		// Click the picture or the name to open a quick view
		[card.querySelector('.product-image'), card.querySelector('.product-name')].forEach(node => {
			node.style.cursor = 'pointer';
			node.addEventListener('click', () => openQuickView(card));
		});
	});

	// ---------- Quick view ----------
	function openQuickView(card) {
		const data = productData(card);
		const box = $('info-content');
		box.replaceChildren();
		const wrap = el('div', 'quick');
		if (data.img) { const img = el('img'); img.src = data.img; img.alt = data.name; wrap.appendChild(img); }
		else { const ph = el('div', 'img-placeholder'); ph.style.background = data.bg; wrap.appendChild(ph); }
		const info = el('div', 'quick-info');
		const add = el('button', 'button full', 'Add to bag'); add.type = 'button';
		add.addEventListener('click', () => { addItem(data); closeInfo(); openDrawer(); });
		info.append(
			el('h3', '', data.name),
			el('p', 'quick-price', money(data.price)),
			el('p', 'note', `Free shipping on orders over ${money(FREE_SHIPPING_OVER)}.`),
			add
		);
		wrap.appendChild(info);
		box.appendChild(wrap);
		setOpen(infoModal, true);
	}

	// ---------- Shipping & Returns ----------
	function openShipping() {
		const box = $('info-content');
		box.replaceChildren();
		box.append(
			el('h3', '', 'Shipping & Returns'),
			el('p', 'policy', `Standard shipping is ${money(SHIPPING_METHODS.standard.base)} (free on orders over ${money(FREE_SHIPPING_OVER)}) and arrives in 3–5 business days. Express is ${money(SHIPPING_METHODS.express.base)} and arrives in 1–2 business days.`),
			el('p', 'policy', 'You can follow your order any time with Track Order. Unworn items can be returned within 30 days for a refund.')
		);
		setOpen(infoModal, true);
	}

	// ---------- Drawer / checkout ----------
	function openDrawer() { closeInfo(); setOpen(drawer, true); }
	function openCheckout() {
		if (!cart.length) return;
		closeDrawer();
		renderSummary();
		$('checkout-view').hidden = false;
		$('confirm-view').hidden = true;
		$('checkout-error').textContent = '';
		setOpen(checkoutModal, true);
	}

	bagLink.addEventListener('click', e => { e.preventDefault(); openDrawer(); });
	$('close-cart').addEventListener('click', closeDrawer);
	$('checkout-btn').addEventListener('click', openCheckout);
	$('close-checkout').addEventListener('click', closeCheckout);
	$('continue-btn').addEventListener('click', closeCheckout);
	$('close-info').addEventListener('click', closeInfo);
	$('shipping-link').addEventListener('click', e => { e.preventDefault(); openShipping(); });
	overlay.addEventListener('click', closeAll);
	checkoutModal.addEventListener('click', e => { if (e.target === checkoutModal) closeCheckout(); });
	infoModal.addEventListener('click', e => { if (e.target === infoModal) closeInfo(); });
	document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeAll(); closeSearch(); } });

	form.addEventListener('submit', e => {
		e.preventDefault();
		const data = Object.fromEntries(new FormData(form));
		const err = $('checkout-error');
		if (!data.name.trim() || !data.address.trim() || !data.city.trim() || !data.postal.trim()) {
			err.textContent = 'Please fill in all delivery details.';
			return;
		}
		if (!isEmail(data.email.trim())) {
			err.textContent = 'Please enter a valid email address.';
			return;
		}
		const method = selectedMethod();
		const total = subtotal() + shipping();
		const orderNo = 'TH-' + Math.floor(100000 + Math.random() * 900000);
		const placedAt = Date.now();
		lastOrder = {
			no: orderNo, name: data.name.trim(), email: data.email.trim().toLowerCase(),
			address: `${data.address.trim()}, ${data.city.trim()} ${data.postal.trim()}`,
			items: cart.map(i => `${i.name} × ${i.qty}`),
			total, shipCost: shipping(), method, placedAt, eta: etaText(method, new Date(placedAt))
		};
		saveOrder(lastOrder);
		$('confirm-text').textContent =
			`Order ${orderNo} is confirmed, ${lastOrder.name.split(' ')[0]}. ` +
			`Total ${money(total)}. ${SHIPPING_METHODS[method].label} shipping — ${lastOrder.eta}. ` +
			`A confirmation will be sent to ${data.email.trim()}.`;
		cart = []; save(); render(); form.reset();
		$('checkout-view').hidden = true;
		$('confirm-view').hidden = false;
	});

	// ---------- Orders & tracking ----------
	function loadOrders() { try { return JSON.parse(localStorage.getItem(ORDERS_KEY)) || []; } catch (e) { return []; } }
	function saveOrder(order) {
		const all = loadOrders(); all.push(order);
		try { localStorage.setItem(ORDERS_KEY, JSON.stringify(all)); } catch (e) {}
	}
	const stageIndex = o => Math.min(STAGES.length - 1, Math.floor((Date.now() - o.placedAt) / DEMO_STAGE_MS));

	function renderTrack(container, order) {
		container.replaceChildren();
		const idx = stageIndex(order);
		container.append(
			el('h4', '', `Order ${order.no}`),
			el('p', 'track-eta', idx === STAGES.length - 1 ? 'Delivered' : order.eta),
			el('p', 'track-meta', `${SHIPPING_METHODS[order.method].label} shipping to ${order.address}`)
		);
		const list = el('ol', 'timeline');
		STAGES.forEach((label, i) => {
			const li = el('li', i < idx ? 'done' : i === idx ? 'current' : '');
			li.appendChild(el('span', 'stage-name', label));
			if (i === 0) li.appendChild(el('small', '', new Date(order.placedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })));
			list.appendChild(li);
		});
		container.append(list, el('p', 'track-meta', order.items.join(' · ') + ` — ${money(order.total)}`));
	}

	function openTracking(prefill) {
		closeDrawer(); closeCheckout();
		const box = $('info-content');
		box.replaceChildren();
		const f = el('form', 'track-form');
		f.noValidate = true;
		const noLabel = el('label', '', 'Order number');
		const noInput = el('input'); noInput.placeholder = 'TH-123456'; noInput.autocomplete = 'off';
		noLabel.appendChild(noInput);
		const emLabel = el('label', '', 'Email used at checkout');
		const emInput = el('input'); emInput.type = 'email';
		emLabel.appendChild(emInput);
		const go = el('button', 'button full', 'Track order'); go.type = 'submit';
		const err = el('p', 'form-error');
		const result = el('div', 'track-result');
		f.append(noLabel, emLabel, err, go);
		box.append(el('h3', '', 'Track your order'), f, result);

		let shown = null;
		function show(order) {
			shown = order;
			renderTrack(result, order);
			clearInterval(trackTimer);
			trackTimer = setInterval(() => shown && renderTrack(result, shown), 5000);
		}
		f.addEventListener('submit', e => {
			e.preventDefault();
			let no = noInput.value.trim().toUpperCase();
			if (/^\d+$/.test(no)) no = 'TH-' + no;
			const order = loadOrders().find(o => o.no === no && o.email === emInput.value.trim().toLowerCase());
			result.replaceChildren();
			if (!order) { err.textContent = 'We couldn’t find an order with that number and email.'; return; }
			err.textContent = '';
			show(order);
		});
		if (prefill) { noInput.value = prefill.no; emInput.value = prefill.email; show(prefill); }
		setOpen(infoModal, true);
	}
	$('track-link').addEventListener('click', e => { e.preventDefault(); closeMenu(); openTracking(); });
	$('track-btn').addEventListener('click', () => openTracking(lastOrder));
	form.addEventListener('change', e => { if (e.target.name === 'shipping') renderSummary(); });

	// ---------- Filter + search ----------
	const navLinks = [...document.querySelectorAll('#main-nav a[data-filter]')];
	const titles = { all: 'New arrivals', women: 'Women', men: 'Men' };
	const searchBar = $('search-bar');
	const searchInput = $('search-input');
	let currentCat = 'all';

	function applyFilter() {
		const q = searchInput.value.trim().toLowerCase();
		let shown = 0;
		products.forEach(card => {
			const cats = card.dataset.cat.split(' ');
			const name = card.querySelector('.product-name').textContent.toLowerCase();
			const visible = (currentCat === 'all' || cats.includes(currentCat)) && (!q || name.includes(q));
			card.hidden = !visible;
			if (visible) shown++;
		});
		$('no-results').hidden = shown > 0;
		$('shop-title').textContent = q ? `Results for “${searchInput.value.trim()}”` : titles[currentCat];
		navLinks.forEach(a => a.classList.toggle('active', a.dataset.filter === currentCat));
	}
	function setCategory(cat) { currentCat = cat; applyFilter(); }
	function openSearch() { searchBar.hidden = false; searchInput.focus(); }
	function closeSearch() {
		if (searchBar.hidden) return;
		searchBar.hidden = true;
		searchInput.value = '';
		applyFilter();
	}

	navLinks.forEach(a => a.addEventListener('click', () => { setCategory(a.dataset.filter); closeMenu(); }));
	$('view-all').addEventListener('click', e => {
		e.preventDefault();
		searchInput.value = '';
		setCategory('all');
		$('shop').scrollIntoView({ behavior: 'smooth' });
	});
	$('search-link').addEventListener('click', e => { e.preventDefault(); searchBar.hidden ? openSearch() : closeSearch(); });
	$('close-search').addEventListener('click', closeSearch);
	searchInput.addEventListener('input', () => {
		applyFilter();
		if (searchInput.value.trim()) $('shop').scrollIntoView({ behavior: 'smooth' });
	});

	// ---------- Mobile menu ----------
	const menuBtn = $('menu-btn');
	const nav = $('main-nav');
	function closeMenu() { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
	menuBtn.addEventListener('click', () => {
		const open = nav.classList.toggle('open');
		menuBtn.setAttribute('aria-expanded', String(open));
	});

	// ---------- Logo + smooth scroll ----------
	$('logo').addEventListener('click', e => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
	document.querySelectorAll('a[href^="#"]').forEach(link => {
		const id = link.getAttribute('href');
		if (id.length < 2) return;
		link.addEventListener('click', e => {
			const target = document.querySelector(id);
			if (target) { e.preventDefault(); target.scrollIntoView({ behavior: 'smooth' }); closeMenu(); }
		});
	});

	// ---------- Newsletter ----------
	const news = document.querySelector('.newsletter form');
	const msg = el('p', 'form-message');
	news.after(msg);
	news.addEventListener('submit', e => {
		e.preventDefault();
		const email = news.querySelector('input').value.trim();
		if (!isEmail(email)) {
			msg.textContent = 'Please enter a valid email address.';
			msg.classList.add('error');
			return;
		}
		msg.textContent = 'Thanks for joining! Check your inbox for 10% off.';
		msg.classList.remove('error');
		news.reset();
	});

	render();
	applyFilter();
});