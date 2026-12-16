import { Loader2 } from "lucide-react";

import { ChatScreen } from "./components/ChatScreen";
import { Login } from "./components/Login";
import { HelpProvider } from "./components/Help";
import { ConfirmProvider, ToastProvider } from "./components/ui";
import { AuthProvider, useAuth } from "./lib/auth";
import { SettingsProvider } from "./lib/settings";

function Gate() {
  const { state } = useAuth();
  if (state.status === "loading") {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-[13px] text-ink-500">
        <Loader2 className="size-4 animate-spin" />
        Connecting to Rankyfy
      </div>
    );
  }
  if (state.status === "signed-out") return <Login notice={state.notice} />;
  return (
    <HelpProvider key={state.me.id}>
      <ChatScreen me={state.me} />
    </HelpProvider>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <Gate />
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </SettingsProvider>
  );
}
