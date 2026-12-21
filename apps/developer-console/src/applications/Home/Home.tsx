import { Navigate, Route, Routes, useParams } from 'react-router-dom';

import { ComputeProvider } from '~/compute/ComputeProvider';
import HomePage from './HomePage';

/** An old guide link (`/home/guides/agent`) opens the guide over Home. */
const GuideRedirect = () => {
  const { id } = useParams();
  return <Navigate to={`/home?guide=${encodeURIComponent(id ?? '')}`} replace />;
};

/** Home, under one compute context: the overview and the guides read sandboxes. */
const Home = () => (
  <ComputeProvider>
    <Routes>
      <Route index element={<HomePage />} />
      <Route path="guides/:id" element={<GuideRedirect />} />
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  </ComputeProvider>
);

export default Home;
