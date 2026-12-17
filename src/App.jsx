import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import XLSXConverter from './components/XLSXConverter';
import TermsAndConditions from './components/TermsAndConditions';
import PrivacyPolicy from './components/PrivacyPolicy';
import ConsentBanner from './components/ConsentBanner';
import Analytics from './utils/Analytics';

const App = () => {
  return (
    <Router>
      <Analytics />
      <Routes>
        <Route path="/" element={<XLSXConverter />} />
        <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      </Routes>
      <ConsentBanner />
    </Router>
  );
};

export default App;
