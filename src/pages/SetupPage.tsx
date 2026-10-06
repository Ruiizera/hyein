export function SetupPage() {
  return (
    <div className="gate">
      <p className="eyebrow">Star Album</p>
      <h1>Connect Supabase to open the binder.</h1>
      <ol className="steps">
        <li>Create a free project at supabase.com.</li>
        <li>Open Authentication, then Sign In / Providers, then Email, and turn off Confirm email.</li>
        <li>In the SQL editor, run supabase/migrations/001_init.sql.</li>
        <li>Copy .env.example to .env and fill in the project URL and anon key.</li>
        <li>On Vercel, set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then deploy.</li>
      </ol>
      <p className="quiet">Use the anon public key. Leave the service role key out of the app.</p>
    </div>
  )
}
