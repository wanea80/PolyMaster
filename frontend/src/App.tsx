import { Routes, Route, NavLink } from 'react-router-dom';
import { Dashboard } from './pages/Dashboard';
import { Wallets } from './pages/Wallets';
import { Trades } from './pages/Trades';

export function App() {
  return (
    <div>
      <nav style={navStyle}>
        <div style={navInner}>
          <span style={logoStyle}>PolyWhale</span>
          <div style={linksStyle}>
            <NavLink to="/" style={linkStyle}>Dashboard</NavLink>
            <NavLink to="/wallets" style={linkStyle}>Wallets</NavLink>
            <NavLink to="/trades" style={linkStyle}>Trades</NavLink>
          </div>
        </div>
      </nav>
      <main style={{ padding: '20px', maxWidth: 1200, margin: '0 auto' }}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/wallets" element={<Wallets />} />
          <Route path="/trades" element={<Trades />} />
        </Routes>
      </main>
    </div>
  );
}

const navStyle: React.CSSProperties = {
  background: '#111118',
  borderBottom: '1px solid #222',
  padding: '12px 20px',
  position: 'sticky',
  top: 0,
  zIndex: 100,
};

const navInner: React.CSSProperties = {
  maxWidth: 1200,
  margin: '0 auto',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const logoStyle: React.CSSProperties = {
  fontSize: 20,
  fontWeight: 700,
  color: '#fff',
};

const linksStyle: React.CSSProperties = {
  display: 'flex',
  gap: 24,
};

const linkStyle: React.CSSProperties = {
  color: '#999',
  fontSize: 14,
  fontWeight: 500,
};
