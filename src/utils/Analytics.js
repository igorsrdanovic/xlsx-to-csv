import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

// Override at build time with VITE_GA_ID=G-XXXX (set to "" to disable GA).
export const GA_TRACKING_ID = import.meta.env.VITE_GA_ID ?? 'G-9WQ5EYZP4G';

const CONSENT_KEY = 'analytics-consent'; // 'granted' | 'denied'
let initialized = false;

const readConsent = () => {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
};

export const getConsent = () => readConsent();

const consentState = (granted) => ({
  analytics_storage: granted ? 'granted' : 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
});

// Consent Mode v2: GA loads with analytics cookies denied, so until the
// visitor accepts it only sends cookieless pings; nothing is sent for ads.
const browserOptedOut = () =>
  navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;

export const analyticsEnabled = () => Boolean(GA_TRACKING_ID) && !browserOptedOut();

export const initGA = () => {
  if (initialized || typeof window === 'undefined' || !analyticsEnabled()) return;
  initialized = true;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };
  window.gtag('consent', 'default', consentState(readConsent() === 'granted'));
  window.gtag('js', new Date());
  // Page views are sent manually on route change (SPA).
  window.gtag('config', GA_TRACKING_ID, { send_page_view: false });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_TRACKING_ID}`;
  document.head.appendChild(script);
};

export const setConsent = (granted) => {
  try {
    localStorage.setItem(CONSENT_KEY, granted ? 'granted' : 'denied');
  } catch {
    // storage blocked: choice applies to this page view only
  }
  if (typeof window.gtag === 'function') {
    window.gtag('consent', 'update', consentState(granted));
  }
  window.dispatchEvent(new Event('analytics-consent-change'));
};

/**
 * Send a GA4 event. Never pass file names, cell contents or raw error
 * messages: the privacy policy promises file data never leaves the browser.
 */
export const trackEvent = (name, params = {}) => {
  if (typeof window.gtag === 'function') {
    window.gtag('event', name, params);
  }
};

export const trackPageView = () => {
  trackEvent('page_view', {
    page_location: window.location.href,
    page_path: window.location.pathname,
    page_title: document.title,
  });
};

// Mount once inside the Router: loads GA and sends a page_view per route.
const Analytics = () => {
  const location = useLocation();

  useEffect(() => {
    initGA();
  }, []);

  useEffect(() => {
    // Defer so the new route has set document.title first.
    const t = setTimeout(trackPageView, 0);
    return () => clearTimeout(t);
  }, [location.pathname]);

  return null;
};

export default Analytics;
