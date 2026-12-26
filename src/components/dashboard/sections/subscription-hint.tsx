import { ShieldCheck } from 'lucide-react';
import { memberSubscription } from '@/lib/native-subscriptions';

export function SubscriptionHint({ runtime, creating }: { runtime?: string; creating?: boolean }) {
  const subscription = memberSubscription(runtime);
  if (!subscription) return null;
  return <div className="flex gap-2.5 rounded-lg border bg-muted/30 p-3 text-sm">
    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
    <div className="space-y-1">
      <p className="font-medium">{subscription.title} · 账号订阅</p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        使用 {subscription.account} 账号的默认模型和套餐额度。{creating ? '创建后请' : '请'}在「资产中心 → 模型 → 模型连接」为此成员管理授权。
      </p>
    </div>
  </div>;
}
