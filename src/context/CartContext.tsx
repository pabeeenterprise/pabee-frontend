import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { LIMITS } from '../utils/validation';

// finalX (OU-36): no more than LIMITS.qtyPerItemMax of one dish in one order (bulk orders go via the counter).
const capNotice = (name: string) =>
  toast(`Max ${LIMITS.qtyPerItemMax} × ${name} per order. For bulk orders please ask at the counter.`, { id: `cap-${name}`, icon: 'ℹ️' });

export interface CartItem {
  id: string;
  name: string;
  price: number;
  qty: number;
  veg: boolean;
  category: string;
}

interface CartContextType {
  cart: CartItem[];
  addToCart: (item: { id: string; name: string; price: number; veg: boolean; category: string }) => void;
  updateQty: (id: string, delta: number) => void;
  cartTotal: number;
  cartCount: number;
  clearCart: () => void;
  replaceCart: (entries: Array<{ dish: any; qty: number }>) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }) {
  // 1. INITIALIZE FROM STORAGE
  // Instead of starting with [], we check memory first.
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const savedCart = localStorage.getItem('pabee_active_cart');
      return savedCart ? JSON.parse(savedCart) : [];
    } catch (error) {
      return [];
    }
  });

  const replaceCart = useCallback((entries: Array<{ dish: any; qty: number }>) => {
    setCart(
      entries
        .filter((e) => Number(e.qty) > 0)
        .map((e) => ({
          ...e.dish,
          qty: Math.min(LIMITS.qtyPerItemMax, Math.max(1, Math.floor(Number(e.qty)))),
        }))
    );
  }, []);

  const addToCart = (item: { id: string; name: string; price: number; veg: boolean; category: string }) => {
    setCart((prev) => {
      const existingItem = prev.find((i) => i.id === item.id);
      
      if (existingItem) {
        if (existingItem.qty >= LIMITS.qtyPerItemMax) { capNotice(item.name); return prev; }
        return prev.map((i) =>
          i.id === item.id ? { ...i, qty: i.qty + 1 } : i
        );
      }
      
      return [...prev, { 
        id: item.id, 
        name: item.name, 
        price: item.price, 
        veg: item.veg, 
        category: item.category,
        qty: 1 
      }];
    });
  };

  const updateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const next = i.qty + delta;
        if (next > LIMITS.qtyPerItemMax) { capNotice(i.name); return i; }
        return { ...i, qty: next };
      }).filter((i) => i.qty > 0)
    );
  };

  useEffect(() => {
    localStorage.setItem('pabee_active_cart', JSON.stringify(cart));
  }, [cart]);

  const clearCart = () => {
    setCart([]); 
    localStorage.removeItem('pabee_active_cart');
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);
  

  return (
<CartContext.Provider
  value={{
    cart,
    addToCart,
    updateQty,
    clearCart,
    replaceCart,
    cartCount,
    cartTotal,
  }}
>      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used within a CartProvider");
  return context;
}