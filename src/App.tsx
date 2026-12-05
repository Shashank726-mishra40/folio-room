import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AboutModal } from './components/AboutModal';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { CookieBanner } from './components/CookieBanner';
import { PageTurnReader } from './components/PageTurnReader';
import { AppProvider, useApp } from './context/AppContext';
import { RentalProvider } from './features/rental/RentalContext';
import { RentalReaderModal } from './features/rental/RentalReaderModal';
import { AdminPage } from './pages/AdminPage';
import { AuthorDashboardPage } from './pages/AuthorDashboardPage';
import { AuthorProfilePage } from './pages/AuthorProfilePage';
import { BookDetailPage } from './pages/BookDetailPage';
import { HomePage } from './pages/HomePage';
import { LegalPage } from './pages/LegalPage';
import { LibraryPage } from './pages/LibraryPage';

const AppShell: React.FC = () => {
  const { toast } = useApp();

  return (
    <>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/books/:slug" element={<BookDetailPage />} />
        <Route path="/authors/:slug" element={<AuthorProfilePage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/author" element={<AuthorDashboardPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/refunds" element={<LegalPage kind="refunds" />} />
        <Route path="/shipping" element={<LegalPage kind="shipping" />} />
        <Route path="/contact" element={<LegalPage kind="contact" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <PageTurnReader />
      <RentalReaderModal />
      <CartDrawer />
      <CheckoutModal />
      <AuthModal />
      <AboutModal />
      <CookieBanner />

      <div id="toast" className={toast ? 'show' : ''} role="status" aria-live="polite">
        {toast ?? ''}
      </div>
    </>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <RentalProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </RentalProvider>
  </AppProvider>
);

export default App;
