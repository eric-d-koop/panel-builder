import { createRoot } from 'react-dom/client';
import { useMemo } from 'react';
import { ClerkProvider, SignedIn, SignedOut, SignIn, UserButton, OrganizationSwitcher, useAuth } from '@clerk/clerk-react';
import '@fontsource/barlow/400.css'; import '@fontsource/barlow/600.css'; import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { Tool, browserStorage } from './App';
import { Cloud } from './Cloud';
import { createApi } from './api';
import { loadInitial } from './store';

function Signed() {
  const { getToken, orgId, userId } = useAuth();
  const api = useMemo(() => createApi(async () => ({ authorization: `Bearer ${await getToken()}` })), [orgId, userId]);
  // remount when the team changes, so one team's project is never shown (or saved) under another
  return <Cloud key={orgId ?? userId} api={api} account={<><OrganizationSwitcher /><UserButton /></>} />;
}

function Root() {
  if (__DEV_AUTH__) return <Cloud api={createApi(async () => ({ 'x-org-id': 'dev-org' }))} />;
  if (__LOCAL_ONLY__ || !__CLERK_PK__) return <Tool initial={loadInitial()} storage={browserStorage} />;
  return (
    <ClerkProvider publishableKey={__CLERK_PK__}>
      <SignedOut><div className="signin"><h1>Panel Builder</h1><SignIn routing="hash" /></div></SignedOut>
      <SignedIn><Signed /></SignedIn>
    </ClerkProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Root />);
