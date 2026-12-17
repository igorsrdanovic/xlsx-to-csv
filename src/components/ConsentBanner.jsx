import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { analyticsEnabled, getConsent, setConsent } from '../utils/Analytics';

export const openConsentBanner = () => window.dispatchEvent(new Event('analytics-consent-open'));

const ConsentBanner = () => {
  const [open, setOpen] = useState(() => analyticsEnabled() && !getConsent());

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('analytics-consent-open', show);
    return () => window.removeEventListener('analytics-consent-open', show);
  }, []);

  if (!open) return null;

  const choose = (granted) => {
    setConsent(granted);
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie preferences"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-gray-200 bg-white shadow-lg"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">
          We use Google Analytics cookies to see how the converter is used. Your files never
          leave your browser. See our{' '}
          <Link to="/privacy-policy" className="text-blue-600 underline">privacy policy</Link>.
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            onClick={() => choose(false)}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
          >
            Decline
          </button>
          <button
            onClick={() => choose(true)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConsentBanner;
