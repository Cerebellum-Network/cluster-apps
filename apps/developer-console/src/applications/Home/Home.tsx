import { Navigate, Route, Routes } from 'react-router-dom';

import { ComputeProvider } from '~/compute/ComputeProvider';
import HomePage from './HomePage';
import { AgentGuide, InferenceGuide } from './GuidePages';

/**
 * Home and its two guides (`/home/guides/inference`, `/home/guides/agent`),
 * under one compute context: the overview and the guides read sandboxes.
 */
const Home = () => (
  <ComputeProvider>
    <Routes>
      <Route index element={<HomePage />} />
      <Route path="guides/inference" element={<InferenceGuide />} />
      <Route path="guides/agent" element={<AgentGuide />} />
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  </ComputeProvider>
);

export default Home;
