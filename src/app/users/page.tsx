import { KeyRound, ShieldCheck, Smartphone, UserPlus } from "lucide-react";
import { Badge, Card, Explain, PageHeader } from "@/components/ui";
import Notice from "@/components/Notice";
import ConfirmDelete from "@/components/ConfirmDelete";
import { input } from "@/lib/styles";
import { authDisabled, deniedIn, listUsers, roleIn, ROLES, strip, type Role } from "@/lib/auth";
import { currentRole } from "@/lib/access";
import { listCompanies } from "@/lib/db";
import { addUser, cancel2fa, changeOwnPassword, confirm2fa, disable2fa, removeUser, resetPassword, setUserModules, setUserRole, start2fa } from "@/lib/auth-actions";
import { MODULES } from "@/lib/modules";
import { groupSecret, otpauthUrl } from "@/lib/totp";

export const dynamic = "force-dynamic";
const btn = "h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700";

export default async function Users({ searchParams }: { searchParams: Promise<{ err?: string; saved?: string }> }) {
  const sp = await searchParams;
  const { user, role, companyId } = await currentRole();
  const company = listCompanies().find((c) => c.id === companyId);
  const owner = role === "owner";
  const all = listUsers();
  const users = all.map(strip);
  const myRec = all.find((x) => x.username === user.username);
  return (
    <>
      <PageHeader title="Потребители" subtitle={`Кой има достъп до „${company?.name || companyId}“ и какво може да прави`} />
      <Notice err={sp.err} ok={sp.saved && "Запазено."} />
      {authDisabled() && <Notice err="Входът е изключен (AUTH_DISABLED=1). Всеки, който отвори програмата, е собственик." />}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px] [&>*]:min-w-0">
        <div className="space-y-6">
          {owner && (
            <Card className="divide-y divide-slate-100">
              {users.map((u) => {
                const r = roleIn(u, companyId);
                const me = u.username === user.username;
                return (
                  <div key={u.username} className="space-y-3 p-4 md:px-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{u.name}{me && <span className="ml-2 text-xs font-normal text-slate-500">(вие)</span>}</p>
                        <p className="text-sm text-slate-500">{u.username}</p>
                      </div>
                      {u.has2fa && <Badge tone="sky">Код от телефон</Badge>}
                      {u.admin ? <Badge tone="green">Главен собственик</Badge> : r ? <Badge tone={r === "owner" ? "green" : r === "accountant" ? "sky" : "slate"}>{ROLES[r]}</Badge> : <Badge>Без достъп</Badge>}
                    </div>
                    {!me && (
                      <div className="flex flex-wrap items-end gap-2">
                        {!u.admin && (
                          <form action={setUserRole} className="flex min-w-0 flex-1 gap-2">
                            <input type="hidden" name="username" value={u.username} />
                            <select name="role" defaultValue={r ?? ""} aria-label="Роля" className={input + " h-11 min-w-0 flex-1"}>
                              <option value="">Без достъп до фирмата</option>
                              {(Object.keys(ROLES) as Role[]).map((k) => <option key={k} value={k}>{ROLES[k]}</option>)}
                            </select>
                            <button className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази</button>
                          </form>
                        )}
                        {user.admin && <ConfirmDelete small action={removeUser} fields={{ username: u.username }} label="Изтрий потребителя" warning="Изтриване на потребителя?" />}
                      </div>
                    )}
                    {!me && !u.admin && r && r !== "owner" && (
                      <details>
                        <summary className="cursor-pointer text-sm font-medium text-slate-600">Достъп до раздели{deniedIn(u, companyId).length > 0 && ` (${MODULES.length - deniedIn(u, companyId).length} от ${MODULES.length})`}…</summary>
                        <form action={setUserModules} className="mt-2 space-y-2">
                          <input type="hidden" name="username" value={u.username} />
                          {MODULES.map((m) => (
                            <label key={m.key} className="flex items-start gap-2 text-sm">
                              <input type="checkbox" name="open" value={m.key} defaultChecked={!deniedIn(u, companyId).includes(m.key)} className="mt-1 h-4 w-4" />
                              <span><span className="font-medium">{m.label}</span> <span className="text-slate-500">– {m.hint}</span></span>
                            </label>
                          ))}
                          <button className="h-11 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Запази достъпа</button>
                        </form>
                      </details>
                    )}
                    {!me && user.admin && (
                      <details>
                        <summary className="cursor-pointer text-sm font-medium text-slate-600">Нова парола…</summary>
                        <form action={resetPassword} className="mt-2 flex gap-2">
                          <input type="hidden" name="username" value={u.username} />
                          <input name="password" type="password" autoComplete="new-password" minLength={8} required placeholder="Поне 8 знака" className={input + " h-11 min-w-0 flex-1"} />
                          <button className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Смени</button>
                        </form>
                      </details>
                    )}
                  </div>
                );
              })}
            </Card>
          )}
          {owner && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><UserPlus size={18} />Нов потребител</h2>
              <form action={addUser} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-sm">Име<input name="name" placeholder="Мария Иванова" className={input + " mt-1"} /></label>
                <label className="block text-sm">Потребителско име<input name="username" required autoCapitalize="none" placeholder="maria" className={input + " mt-1"} /></label>
                <label className="block text-sm">Парола<input name="password" type="password" autoComplete="new-password" minLength={8} required className={input + " mt-1"} /></label>
                <label className="block text-sm">Роля в тази фирма
                  <select name="role" defaultValue="accountant" className={input + " mt-1"}>{(Object.keys(ROLES) as Role[]).map((k) => <option key={k} value={k}>{ROLES[k]}</option>)}</select>
                </label>
                <div className="sm:col-span-2"><button className={btn}>Добави</button></div>
              </form>
            </Card>
          )}
          {!owner && <Card className="p-5 text-sm text-slate-600">Вашата роля в тази фирма е „{ROLES[role]}“. Потребителите се управляват от собственика.</Card>}
          {!authDisabled() && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={18} />Смяна на моята парола</h2>
              <form action={changeOwnPassword} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-sm">Текуща парола<input name="old" type="password" autoComplete="current-password" required className={input + " mt-1"} /></label>
                <label className="block text-sm">Нова парола<input name="password" type="password" autoComplete="new-password" minLength={8} required className={input + " mt-1"} /></label>
                <div className="sm:col-span-2"><button className={btn}>Смени паролата</button></div>
              </form>
            </Card>
          )}
          {myRec && (
            <Card className="p-5" id="2fa">
              <h2 className="flex items-center gap-2 font-semibold"><Smartphone size={18} />Двуфакторен вход</h2>
              {myRec.totp ? (
                <>
                  <p className="mt-1 text-sm text-slate-600"><Badge tone="green">Включен</Badge> При вход освен паролата се иска и 6-цифрен код от приложението на телефона.</p>
                  <form action={disable2fa} className="mt-3 flex gap-2">
                    <input name="password" type="password" autoComplete="current-password" required placeholder="Паролата ви" aria-label="Парола" className={input + " h-11 min-w-0 flex-1"} />
                    <button className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50">Изключи</button>
                  </form>
                  <p className="mt-3 text-xs text-slate-500">Изгубен телефон: собственик на фирмата ви дава нова парола и кодът се изключва. Ако сте единственият главен собственик, на сървъра махнете реда „totp“ за вашето име във файла data/users.json.</p>
                </>
              ) : myRec.totpPending ? (
                <div className="mt-2 space-y-3 text-sm">
                  <p className="text-slate-600">1. Инсталирайте на телефона приложение за кодове: Google Authenticator, Microsoft Authenticator или подобно.</p>
                  <p className="text-slate-600">2. В приложението изберете „Добави“ → „Въведи ключ“ и препишете този ключ (или, ако сте на телефона, натиснете бутона):</p>
                  <p className="select-all rounded-lg bg-slate-50 p-3 text-center font-mono text-base tracking-wider ring-1 ring-slate-200">{groupSecret(myRec.totpPending)}</p>
                  <a href={otpauthUrl(myRec.totpPending, myRec.username)} className="inline-flex h-10 items-center rounded-xl px-3 font-semibold ring-1 ring-slate-200 hover:bg-slate-50">Отвори в приложението на телефона</a>
                  <p className="text-slate-600">3. Въведете кода, който приложението показва:</p>
                  <form action={confirm2fa} className="flex gap-2">
                    <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required placeholder="123 456" aria-label="Код" className={input + " h-11 min-w-0 flex-1 text-center tracking-widest"} />
                    <button className={btn}>Включи</button>
                  </form>
                  <form action={cancel2fa}><button className="text-sm font-medium text-slate-500 underline">Откажи</button></form>
                </div>
              ) : (
                <>
                  <p className="mt-1 text-sm text-slate-600">Ако някой научи паролата ви, без телефона ви пак няма да може да влезе. Препоръчително за собственика и счетоводителя.</p>
                  <form action={start2fa} className="mt-3"><button className={btn}>Включи двуфакторен вход</button></form>
                </>
              )}
            </Card>
          )}
        </div>
        <Explain title="Роли">
          <span className="flex items-start gap-2"><ShieldCheck size={16} className="mt-0.5 shrink-0" /><span><b>Собственик</b>: всичко, включително хората и архивите. <b>Счетоводител</b>: въвежда и променя документи, вижда дневника на действията. <b>Само преглед</b>: вижда, но не може да променя нищо. Ролите са отделни за всяка фирма: сменете фирмата, за да дадете достъп до нея.</span></span>
        </Explain>
      </div>
    </>
  );
}
