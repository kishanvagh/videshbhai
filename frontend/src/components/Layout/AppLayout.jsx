import { createContext, useContext, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import ErrorBoundary from '../ErrorBoundary';

const LayoutContext = createContext({
  mobileNavOpen: false,
  setMobileNavOpen: () => {},
});

export const useLayout = () => useContext(LayoutContext);

export default function AppLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <LayoutContext.Provider value={{ mobileNavOpen, setMobileNavOpen }}>
      <div className="min-h-screen flex bg-slate-50">
        <Sidebar />
        <main className="lg:ml-64 flex-1 min-w-0 min-h-screen bg-slate-50 flex flex-col">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </LayoutContext.Provider>
  );
}
