import { redirect } from "next/navigation";

// The sign-in page lives at /login. This route exists so a link that says
// /signin (the form the reviewer may have been given) still lands there.
export default function SigninAlias() {
  redirect("/login");
}
