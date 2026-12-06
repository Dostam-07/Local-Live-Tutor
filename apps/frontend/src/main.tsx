import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import "./index.css";

import App from "./App";
import WelcomeBoardPage from "./features/session/WelcomeBoardPage";
import WorkspacePage from "./features/session/WorkspacePage";
import SettingsPage from "./features/settings/SettingsPage";
import HistoryPage from "./features/history/HistoryPage";
import ParentPage from "./features/parent/ParentPage";
import MyLearningPage from "./features/learning/MyLearningPage";
import TranscriptPage from "./features/transcript/TranscriptPage";
import ProgressPage from "./features/progress/ProgressPage";
import WhatIfPage from "./features/whatif/WhatIfPage";
import SubjectsPage from "./features/subjects/SubjectsPage";
import LearningLibraryPage from "./features/library/LearningLibraryPage";
import DocumentsPage from "./features/documents/DocumentsPage";
import PreferencesPage from "./features/preferences/PreferencesPage";
import SearchPage from "./features/search/SearchPage";

const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    children: [
      { index: true, element: <WelcomeBoardPage /> },
      { path: "learning", element: <MyLearningPage /> },
      { path: "history", element: <HistoryPage /> },
      { path: "transcript", element: <TranscriptPage /> },
      { path: "sessions/:sessionId/transcript", element: <TranscriptPage /> },
      { path: "progress", element: <ProgressPage /> },
      { path: "what-if", element: <WhatIfPage /> },
      { path: "subjects", element: <SubjectsPage /> },
      { path: "library", element: <LearningLibraryPage /> },
      { path: "documents", element: <DocumentsPage /> },
      { path: "preferences", element: <PreferencesPage /> },
      { path: "search", element: <SearchPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "parent", element: <ParentPage /> },
      { path: "sessions/:sessionId", element: <WorkspacePage /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
