import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import Categories from './components/Categories';
import ProductList from './components/ProductList';
import Checkout from './components/Checkout';
import SearchBar from './components/SearchBar';
import AnimatedNumber from './components/AnimatedNumber';
import { formatPrice } from './utils';
import { useLiveCatalog, updateCartPrices, pricesDiffer } from './liveCatalog';
import { useResumeUpdate } from './useResumeUpdate';
import { loadLastOrder, saveLastOrder } from './orderStorage';
import { loadCart, restoreCart, saveCart, loadCartNotice, clearCartNotice } from './cartStorage';
import { loadPendingOrder, preparePendingOrder, clearPendingOrder, postOrder, trackOrder } from './pendingOrder';


const App = () => {
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [lastOrder, setLastOrder] = useState(loadLastOrder);
  const [view, setView] = useState('categories'); // 'categories', 'products', 'checkout'
  const [pendingOrder, setPendingOrder] = useState(loadPendingOrder);
  const firstRequest = useRef(null);
  const [waiting, setWaiting] = useState(false);
  const [checkoutDetails, setCheckoutDetails] = useState(null);
  const { catalog } = useLiveCatalog(Boolean(pendingOrder));
  const [draft] = useState(() => loadCart(catalog));
  const [cart, setCart] = useState(draft.items);
  const [notice] = useState(loadCartNotice);
  useEffect(clearCartNotice, []);
  const [missingCount, setMissingCount] = useState(draft.missing.length + notice.missingCount);
  const [storageFailed, setStorageFailed] = useState(false);
  const checkoutBackView = useRef('categories');
  const categories = catalog.categories;
  const allProducts = catalog.productsByCategory;
  const products = allProducts[selectedCategory] || [];
  const filteredProducts = searchTerm ? [...products].sort((a, b) =>
    Number(b.name.toLowerCase().includes(searchTerm)) - Number(a.name.toLowerCase().includes(searchTerm))
  ) : products;
  const [priceNotice, setPriceNotice] = useState(Boolean(notice.priceNotice));
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  useLayoutEffect(() => {
    // While awaiting confirmation, the frozen request takes priority over the draft.
    if (!pendingOrder) setStorageFailed(!saveCart(cart));
  }, [cart, pendingOrder]);

  useResumeUpdate({
    blocked: view === 'checkout' || Boolean(pendingOrder) || storageFailed,
    cart, missingCount, priceNotice,
  });

  useLayoutEffect(() => {
    if (view === 'products' && !catalog.productsByCategory[selectedCategory]?.length) {
      setView('categories');
    }
  }, [catalog, selectedCategory, view]);

  useLayoutEffect(() => {
    // Never change the frozen request while its acceptance is being checked.
    if (!pendingOrder) {
      const updated = updateCartPrices(cartRef.current, catalog);
      const removed = cartRef.current.length - updated.length;
      const repriced = pricesDiffer(cartRef.current, updated);
      if (removed) setMissingCount(count => count + removed);
      if (repriced) setPriceNotice(true);
      if (removed || repriced) setCart(updated);
    }
  }, [catalog, pendingOrder]);

  useEffect(() => {
    if (!pendingOrder) return undefined;
    return trackOrder(pendingOrder, firstRequest.current, {
      waiting: () => setWaiting(true),
      confirmed: (data) => {
        // Finish storage changes before showing the blocking confirmation dialog.
        saveCart([]);
        setLastOrder(saveLastOrder(pendingOrder.items));
        clearPendingOrder(pendingOrder.orderId);
        firstRequest.current = null;
        setWaiting(false);
        setMissingCount(0);
        setPriceNotice(false);
        setCheckoutDetails(null);
        setCart([]);
        setView('categories');
        setPendingOrder(null);
        alert(data.testMode
          ? 'Тестовый заказ сохранён на компьютере. В Telegram и Google Sheets ничего не отправлено.'
          : 'Мы приняли ваш заказ!');
      },
      rejected: (message) => {
        const restored = restoreCart(pendingOrder.items, catalogRef.current);
        saveCart(restored.items);
        clearPendingOrder(pendingOrder.orderId);
        firstRequest.current = null;
        setWaiting(false);
        setCheckoutDetails(pendingOrder);
        setMissingCount(restored.missing.length);
        setCart(restored.items);
        setView(restored.items.length ? 'checkout' : 'categories');
        // Unpausing useLiveCatalog refreshes prices before the next confirmation.
        setPendingOrder(null);
        alert(message);
      },
    });
  }, [pendingOrder]);
  const handleSelectCategory = (categoryName) => {
    setSelectedCategory(categoryName);
    setSearchTerm('');
    setView('products');
  };

  const handleAddToCart = (productId) => {
    const product = products.find((p) => p.id === productId);
    const existingItem = cart.find((item) => item.id === productId);
    if (!existingItem && !product) return;

    if (existingItem) {
      setCart(
        cart.map((item) =>
          item.id === productId
            ? { ...item, quantity: item.quantity + 1 }
            : item
        )
      );
    } else {
      setCart([...cart, { ...product, quantity: 1 }]);
    }
  };

  const handleRemoveFromCart = (productId) => {
    const existingItem = cart.find((item) => item.id === productId);

    if (existingItem) {
      if (existingItem.quantity <= 1) {
        setCart(cart.filter((item) => item.id !== productId));
      } else {
        setCart(
          cart.map((item) =>
            item.id === productId
              ? { ...item, quantity: item.quantity - 1 }
              : item
          )
        );
      }
    }
  };

   const handleSetCartQuantity = (productId, nextQuantity) => {
    const product = products.find((p) => p.id === productId);
    const normalizedQuantity = Number.parseFloat(nextQuantity);

    if (!Number.isFinite(normalizedQuantity)) {
      return;
    }

    if (normalizedQuantity <= 0) {
      setCart((prevCart) => prevCart.filter((item) => item.id !== productId));
      return;
    }

    setCart((prevCart) => {
      const existingItem = prevCart.find((item) => item.id === productId);

      if (existingItem) {
        return prevCart.map((item) =>
          item.id === productId ? { ...item, quantity: normalizedQuantity } : item
        );
      }

      if (!product) {
        return prevCart;
      }

      return [...prevCart, { ...product, quantity: normalizedQuantity }];
    });
  };

  const handleDeleteFromCart = (productId) => {
    setCart(cart.filter((item) => item.id !== productId));
  };

  const handleCheckout = () => {
    if (cart.length === 0) {
      alert('Ваша корзина пуста.');
      return;
    }
    checkoutBackView.current = view;
    setView('checkout');
  };

  const handleOrderSubmit = async (orderDetails) => {
    if (!cart.length) {
      alert('Ваша корзина пуста.');
      return;
    }
    try {
      // The server checks prices before committing. Don't delay the first POST
      // for a second catalog download or a separate status request.
      const pending = await preparePendingOrder({
        ...orderDetails, items: cart, timestamp: orderDetails.timestamp || new Date().toISOString(),
      }, (created) => { firstRequest.current = postOrder(created); });
      setPendingOrder(pending);
    } catch {
      alert('Не удалось сохранить запрос в браузере. Разрешите локальное хранение данных и повторите оформление. Заказ не отправлен.');
    }
  };

  const handleRepeatOrder = () => {
    if (lastOrder && lastOrder.length > 0) {
      const { items: reconstructedCart, missing: missingItems } = restoreCart(lastOrder, catalog);

      if (reconstructedCart.length === 0) {
        alert(
          missingItems.length > 0
            ? `Не удалось повторить заказ. Товары недоступны: ${missingItems.join(', ')}`
            : 'Предыдущий заказ отсутствует.'
        );
        return;
      }

      if (missingItems.length > 0) {
        alert(`Некоторые товары недоступны и не были добавлены: ${missingItems.join(', ')}`);
      }

      if (cart.length && !window.confirm('Заменить товары в корзине прошлым заказом?')) return;
      setMissingCount(0);
      setCart(reconstructedCart);
      checkoutBackView.current = 'categories';
      setView('checkout');
    } else {
      alert('Предыдущий заказ отсутствует.');
    }
  };

  if (pendingOrder) return (
    <main className="app-shell order-pending">
      <section className="order-pending-card" aria-labelledby="order-pending-title">
        <div className="order-pending-loader" aria-hidden="true">
          <span className="order-pending-ring" />
          <svg viewBox="0 0 48 48" fill="none">
            <path d="M10 19h28l-3 20H13l-3-20Z" />
            <path d="m16 19 8-11 8 11M19 26v6m10-6v6" />
          </svg>
        </div>
        <h2 id="order-pending-title" className="checkout-heading">Оформляем заказ</h2>
        <p className="order-pending-status" role="status" aria-live="polite">
          {waiting
            ? 'Проверяем, принят ли заказ. Если связь прервалась, проверка продолжится автоматически. Повторно оформлять заказ не нужно.'
            : 'Ваш заказ обрабатывается'}
        </p>
      </section>
    </main>
  );

  return (
    <div className="app-shell">
      {storageFailed && cart.length > 0 && <p role="status" className="cart-notice">
        Не удалось сохранить корзину на этом устройстве. Не закрывайте страницу.
      </p>}
      {missingCount > 0 && <p role="status" className="cart-notice">
        Убрали недоступные товары из корзины ({missingCount}).
        <button type="button" onClick={() => setMissingCount(0)}>Понятно</button>
      </p>}
      {priceNotice && <p role="status" style={{ padding: '10px', background: '#fff3cd', color: '#664d03' }}>
        Цены обновились. Проверьте сумму заказа.
      </p>}
      {process.env.NODE_ENV === 'development' && process.env.REACT_APP_LOCAL_ORDER_TEST === 'true' && (
        <div role="status" style={{ padding: '12px', background: '#fff3cd', color: '#664d03', textAlign: 'center' }}>
          Тестовый режим — заказы сохраняются только на этом компьютере. Telegram и Google Sheets отключены.
        </div>
      )}
      <header className="app-header">
       <picture>
          <source srcSet="/Logo.avif" type="image/avif" />
          <source srcSet="/Logo.webp" type="image/webp" />
          <img
            src="/Logo.png"
            alt="Grocery Store Logo"
            className="app-logo"
          />
        </picture>
        {view === 'categories' && (cart.length > 0 || lastOrder.length > 0) && (
          <div className="cart-actions">
            {cart.length > 0 && (
              <button type="button" className="checkout-button" onClick={handleCheckout}>
                Корзина ({cart.length})
              </button>
            )}
            {lastOrder.length > 0 && (
              <button type="button" className="repeat-order-button fade-in" onClick={handleRepeatOrder}>
                Повторить прошлый заказ 🔁
              </button>
            )}
          </div>
        )}
      </header>
      {view === 'categories' && (
        <Categories
          categories={categories}
          onSelectCategory={handleSelectCategory}

        />
      )}
      {view === 'products' && (
        <>
          <SearchBar onSearch={term => setSearchTerm(term.trim().toLowerCase())} />
          <ProductList
            products={filteredProducts}
            onAdd={handleAddToCart}
            onRemove={handleRemoveFromCart}
            onSetQuantity={handleSetCartQuantity}
            onBack={() => setView('categories')}
            onCheckout={handleCheckout} // Pass handleCheckout here
            cart={cart}
          />
<div className="checkout-order-summary">
            <h3><strong>Ваш заказ</strong></h3>
            {cart.length ? (
              <>
                <ul style={{ listStyleType: 'none', padding: 0 }}>
                  {cart.map((item) => (
                    <li key={item.id} className="checkout-item">
                      <span className="checkout-item-name">{item.name}</span>
                      <div className="checkout-item-quantity">
                        <button
                          className="quantity-button"
                          onClick={() => handleRemoveFromCart(item.id)}
                        >
                          -
                        </button>
                        <AnimatedNumber
                          value={item.quantity}
                          className="quantity-value"
                        />
                        <button
                          className="quantity-button"
                          onClick={() => handleAddToCart(item.id)}
                        >
                          +
                        </button>
                      </div>
                      <span className="checkout-item-price">
                        ₸
                        <AnimatedNumber
                          value={formatPrice(item.quantity * item.price)}
                        />
                      </span>
                      <button
                        className="remove-item-button"
                        onClick={() => handleDeleteFromCart(item.id)}
                      >
                        🗑️
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="total">
                  Сумма Заказа: ₸
                  <AnimatedNumber
                    value={formatPrice(
                      cart.reduce(
                        (acc, item) => acc + item.quantity * item.price,
                        0
                      )
                    )}
                  />
                </div>
              </>
            ) : (
            <p>Ваша Корзина Пуста.</p>

            )}
          </div>
          {/* The Checkout button has been moved to ProductList.js */}
        </>
      )}
      {view === 'checkout' && (
        <Checkout
          initialDetails={checkoutDetails}
          cart={cart}
          onSubmit={handleOrderSubmit}
          onBack={() => setView(checkoutBackView.current)}
          onAdd={handleAddToCart}
          onRemove={handleRemoveFromCart}
          onSetQuantity={handleSetCartQuantity}
          onDelete={handleDeleteFromCart}
        />
      )}
    </div>
  );
};

export default App;
