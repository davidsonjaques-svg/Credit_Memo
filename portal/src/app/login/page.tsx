import { Brand } from "../brand";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="bg-navy px-5 pt-14 pb-28 text-center text-white"><Brand /></div>
      <div className="mx-auto -mt-16 w-[calc(100%-2.5rem)] max-w-md rounded-xl bg-white p-6 sm:p-8"><LoginForm /></div>
    </main>
  );
}
