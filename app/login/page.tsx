import { signIn, signUp } from "@/app/login/actions";
import { AuthCacheReset } from "@/components/auth-cache-reset";
import { Button } from "@/components/ui/button";
import { authErrorMessage, loginDestination } from "@/lib/supabase/auth-feedback";

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const params = await searchParams;
  const error =
    typeof params.error === "string" ? authErrorMessage(params.error) : null;
  const message = typeof params.message === "string" ? params.message : null;
  const reviewEntry = loginDestination(params.next) === "/review";

  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <AuthCacheReset />
      <aside aria-label="产品介绍" className="relative hidden flex-col justify-between overflow-hidden bg-panel p-12 text-panel-foreground lg:flex xl:p-16">
        <div aria-hidden="true" className="pointer-events-none absolute -top-32 -right-32 size-[28rem] rounded-full bg-brand/20 blur-3xl" />
        <p className="brand-mark relative flex items-center gap-2.5 text-2xl">
          <span aria-hidden="true" className="size-3 rounded-full bg-brand" />
          OfferPilot
        </p>
        <div className="relative">
          <p className="eyebrow">Interview training</p>
          <p className="mt-4 max-w-md font-serif text-5xl leading-tight font-medium">
            把八股和算法，练成肌肉记忆。
          </p>
          <ul className="mt-10 max-w-md space-y-6">
            {[
              ["主动回忆", "先自己说出要点，再对照答案，而不是反复阅读。"],
              ["按掌握度复习", "每次真实表现都会决定下一次复习的时间。"],
              ["图谱驱动模拟面试", "按知识前置关系挑题，整场结束后给出能力报告。"],
            ].map(([title, detail]) => (
              <li className="flex gap-4" key={title}>
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" />
                <span>
                  <span className="block font-serif text-xl font-medium">{title}</span>
                  <span className="mt-1 block text-sm leading-6 text-panel-muted">{detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-panel-subtle">八股主动回忆与算法复习的求职训练系统</p>
      </aside>

      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
      <section className="w-full max-w-sm">
        <p className="brand-mark mb-8 flex items-center gap-2 text-xl lg:hidden">
          <span aria-hidden="true" className="size-2.5 rounded-full bg-brand" />
          OfferPilot
        </p>
        <div className="mb-8">
          <p className="eyebrow hidden lg:block">Welcome back</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">{reviewEntry ? "登录后开始八股复习" : "登录训练系统"}</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            记录真实训练表现，按掌握度安排下一次复习。
          </p>
        </div>

        <form className="space-y-4">
          {reviewEntry ? <input type="hidden" name="next" value="/review" /> : null}
          <label className="block space-y-1.5 text-sm font-medium">
            邮箱
            <input
              className="h-11 w-full rounded-xl border bg-card px-3.5 font-normal outline-none"
              type="email"
              name="email"
              autoComplete="email"
              required
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            密码
            <input
              className="h-11 w-full rounded-xl border bg-card px-3.5 font-normal outline-none"
              type="password"
              name="password"
              minLength={8}
              autoComplete="current-password"
              required
            />
          </label>

          {error ? (
            <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="rounded-2xl bg-secondary px-4 py-3 text-sm">{message}</p>
          ) : null}

          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button className="h-11 rounded-full" type="submit" formAction={signIn} size="lg">
              登录
            </Button>
            <Button className="h-11 rounded-full" type="submit" formAction={signUp} variant="outline" size="lg">
              注册
            </Button>
          </div>
        </form>
      </section>
      </div>
    </main>
  );
}
