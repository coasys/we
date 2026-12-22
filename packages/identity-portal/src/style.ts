// The identity window's look, as a side-effect import for a page that is not the window: the tokens,
// the app's theme (built by `identityWindowConfig` in `vite.js`, which the page's build must use) and
// the window's own rules for headings, buttons, fields, the word grid and the QR code.
import '@we/tokens/css';
import 'virtual:we-identity-theme.css';
import './identity.css';
