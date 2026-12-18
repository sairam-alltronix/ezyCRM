import { Navigate, useParams } from "react-router-dom";

export default function WorkspaceLogin() {
  const { tenantId = "" } = useParams<{ tenantId: string }>();
  // Render workspace sign-in inside AuthProvider so successful login updates
  // the same authenticated session state used by the CRM routes.
  return <Navigate to={`/?workspace=${encodeURIComponent(tenantId)}`} replace/>;
}
