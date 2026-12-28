import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { ManagerModelDialog } from './manager-model-dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ModelSelectionOption } from '@/lib/model-catalog';

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <>{children}</> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({ children, value, onValueChange }: { children: React.ReactNode; value: string; onValueChange: (_value: string) => void }) =>
    <select aria-label="运行时" value={value} onChange={event => onValueChange(event.target.value)}>{children}</select>,
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => <option value={value}>{children}</option>,
}));

function boundOption(alias: string, providerName: string): ModelSelectionOption {
  return {
    alias,
    kind: 'configured',
    binding: {
      requestModelAlias: alias,
      routeName: `route-${alias}`,
      providerName,
      targetModel: `target-${alias}`,
      available: true,
    },
  };
}

const MODEL_OPTIONS: ModelSelectionOption[] = [
  boundOption('team-chat', 'provider-a'),
  boundOption('team-next', 'provider-a'),
  boundOption('alias-b', 'provider-b'),
  { alias: 'qwen3.6-plus', kind: 'builtin' },
];

function renderDialog({
  model = '',
  modelProvider,
  onSubmit = vi.fn((_model: string, _provider: string) => {}),
}: {
  model?: string;
  modelProvider?: string;
  onSubmit?: (_model: string, _provider: string) => void;
} = {}) {
  render(
    <TooltipProvider>
      <ManagerModelDialog
        open
        managerName="manager-1"
        runtime="qwenpaw"
        model={model}
        modelProvider={modelProvider}
        modelOptions={MODEL_OPTIONS}
        saving={false}
        onCancel={() => {}}
        onSubmit={onSubmit}
      />
    </TooltipProvider>,
  );
  return { onSubmit };
}

function chooseOption(input: HTMLElement, name: string) {
  fireEvent.focus(input);
  fireEvent.mouseDown(
    within(input.parentElement as HTMLElement).getByRole('option', { name }),
  );
}

const providerInput = () => screen.getByLabelText('模型连接');
const modelInput = () => screen.getByLabelText('模型');

describe('ManagerModelDialog Provider → Model', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('切换到账号订阅后隐藏网关表单且不提交原模型、连接和镜像', () => {
    const { onSubmit } = renderDialog({ model: 'team-chat', modelProvider: 'provider-a' });
    fireEvent.change(screen.getByLabelText('运行时'), { target: { value: 'antigravity' } });
    expect(providerInput()).toHaveValue('antigravity');
    expect(screen.queryByLabelText('镜像')).toBeNull();
    expect(providerInput()).toHaveDisplayValue('Google Antigravity · 账号订阅');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSubmit).toHaveBeenCalledWith('', '', 'antigravity', '', undefined);
  });

  it('Provider 在 Model 之前', () => {
    renderDialog();

    const provider = providerInput();
    const model = modelInput();
    expect(
      provider.compareDocumentPosition(model) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('保存调用 onSubmit(model, provider)', () => {
    const { onSubmit } = renderDialog();

    chooseOption(providerInput(), 'provider-a');
    chooseOption(modelInput(), 'team-chat');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('team-chat', 'provider-a', 'qwenpaw', '', undefined);
  });

  it('整体审批仅提供两项且不会把未配置显示为已开启', () => {
    const { onSubmit } = renderDialog();
    expect(screen.getByRole('radio', { name: '请求审批' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: '自动通过' })).not.toBeChecked();
    chooseOption(providerInput(), 'provider-a');
    chooseOption(modelInput(), 'team-chat');
    fireEvent.click(screen.getByRole('radio', { name: '自动通过' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSubmit).toHaveBeenCalledWith('team-chat', 'provider-a', 'qwenpaw', '', 'allow');
  });

  it('preserves the saved model connection when only the runtime changes', () => {
    const { onSubmit } = renderDialog({ model: 'team-chat' });
    expect(providerInput()).toHaveValue('provider-a');
    fireEvent.change(screen.getByLabelText('运行时'), { target: { value: 'codex' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSubmit).toHaveBeenCalledWith('team-chat', '', 'codex', '', undefined);
  });

  it('scopes suggestions and changes to the inferred connection without dirtying the form', () => {
    const { onSubmit } = renderDialog({ model: 'team-chat' });
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    fireEvent.focus(modelInput());
    expect(screen.queryByRole('option', { name: 'alias-b' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'qwen3.6-plus' })).toBeNull();
    chooseOption(modelInput(), 'team-next');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSubmit).toHaveBeenCalledWith('team-next', 'provider-a', 'qwenpaw', '', undefined);
  });

  it('clears the previous model and scopes suggestions when switching connections', () => {
    renderDialog({ model: 'team-chat' });
    chooseOption(providerInput(), 'provider-b');
    expect(modelInput()).toHaveValue('');
    fireEvent.focus(modelInput());
    expect(screen.getByRole('option', { name: 'alias-b' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'team-chat' })).toBeNull();
  });

  it('未选择连接时禁止保存', () => {
    const { onSubmit } = renderDialog({ model: 'legacy-model' });

    fireEvent.change(modelInput(), { target: { value: 'qwen3.6-plus' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('Provider 跟随 alias binding 自动填充并下发（未手选）', () => {
    const { onSubmit } = renderDialog({ model: 'legacy-model' });

    chooseOption(modelInput(), 'alias-b');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('alias-b', 'provider-b', 'qwenpaw', '', undefined);
  });

  it('用户手选 Provider 优先于 binding 自动填充', () => {
    const { onSubmit } = renderDialog({ model: 'legacy-model' });

    // 先选 alias-b → provider 自动跟随 provider-b（未手选）；再手选 provider-a，
    // 模型被清空后按 provider-a 的候选重新选择。
    chooseOption(modelInput(), 'alias-b');
    chooseOption(providerInput(), 'provider-a');
    chooseOption(modelInput(), 'team-chat');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('team-chat', 'provider-a', 'qwenpaw', '', undefined);
  });
});

afterEach(cleanup);

it('discards Google drafts when moving to the ChatGPT subscription', () => {
  const { onSubmit } = renderDialog({ model: 'team-chat' });
  fireEvent.change(screen.getByLabelText('运行时'), { target: { value: 'antigravity' } });
  fireEvent.change(screen.getByLabelText('订阅模型'), { target: { value: 'gemini-helium' } });
  fireEvent.change(providerInput(), { target: { value: 'codex-chatgpt' } });
  expect(screen.getByLabelText('订阅模型')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('订阅模型'), { target: { value: 'gpt-6.3-astra' } });
  fireEvent.change(screen.getByLabelText('思考强度'), { target: { value: 'high' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(onSubmit).toHaveBeenCalledWith('', '', 'codex-chatgpt', '', undefined, { nativeModel: 'gpt-6.3-astra', nativeEffort: 'high' });
});

it('switches a Manager from gateway to an independent subscription model and effort', () => {
  const { onSubmit } = renderDialog({ model: 'team-chat' });
  fireEvent.change(screen.getByLabelText('运行时'), { target: { value: 'antigravity' } });
  fireEvent.change(screen.getByLabelText('订阅模型'), { target: { value: 'gemini-helium' } });
  fireEvent.change(screen.getByLabelText('思考强度'), { target: { value: 'low' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(onSubmit).toHaveBeenCalledWith('', '', 'antigravity', '', undefined, { nativeModel: 'gemini-helium', nativeEffort: 'low' });
});
