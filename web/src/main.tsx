import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import './styles.css';
import Layout from './components/Layout';
import Systems from './pages/Systems';
import SystemDetail from './pages/SystemDetail';
import Collections from './pages/Collections';
import CollectionDetail from './pages/CollectionDetail';
import Bios from './pages/Bios';
import Wanted from './pages/Wanted';
import Activity from './pages/Activity';
import History from './pages/History';
import Settings from './pages/Settings';
import SystemInfo from './pages/SystemInfo';

const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Systems /> },
      { path: 'system/:id', element: <SystemDetail /> },
      { path: 'collections', element: <Collections /> },
      { path: 'collections/:id', element: <CollectionDetail /> },
      { path: 'bios', element: <Bios /> },
      { path: 'wanted', element: <Wanted /> },
      { path: 'activity', element: <Activity /> },
      { path: 'history', element: <History /> },
      { path: 'system', element: <Navigate to="/system/status" replace /> },
      { path: 'system/status', element: <SystemInfo tab="status" /> },
      { path: 'system/tasks', element: <SystemInfo tab="tasks" /> },
      { path: 'system/logs', element: <SystemInfo tab="logs" /> },
      { path: 'settings', element: <Settings /> },
      { path: 'settings/:tab', element: <Settings /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
