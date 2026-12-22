import type { Metadata } from "next";
import { currentUser } from "@/lib/server/auth";
import { listUserSquads } from "@/lib/server/community";
import { AuthForm } from "@/components/account/auth-form";
import { AccountSettings } from "@/components/account/account-settings";
import { MySquads } from "@/components/account/my-squads";

export const metadata: Metadata = { title: "Account", robots: { index: false } };

export default async function AccountPage() {
  const user = await currentUser();
  const squads = user ? await listUserSquads(user.id) : [];
  return (
    <div className="mx-auto max-w-[720px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">{user ? user.name : "Account"}</h1>
        <p className="mt-2 max-w-[60ch] text-ink-2">
          {user
            ? "Your saved squads. Publish one to put it on the Community page."
            : "An account is optional. Without one your squad draft stays on this device and you can still save and share links. A username and password let you keep squads and favourites together on every device, and publish squads to Community."}
        </p>
      </header>
      {user ? (
        <div className="space-y-10">
          <MySquads initial={squads} />
          <AccountSettings username={user.username} name={user.name} displayName={user.displayName} isAdmin={user.isAdmin} />
        </div>
      ) : (
        <AuthForm />
      )}
    </div>
  );
}
