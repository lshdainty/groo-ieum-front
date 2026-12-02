import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { Button } from '@/shared/ds/button';
import { Callout } from '@/shared/ds/callout';
import { ResponsiveDialog, ResponsiveDialogBody, ResponsiveDialogCancel, ResponsiveDialogContent, ResponsiveDialogFooter } from '@/shared/ds/dialog';
import { Field } from '@/shared/ds/field';
import { Input } from '@/shared/ds/input';
import { useSnackbar } from '@/shared/ds/snackbar';
import { PasswordRequirements } from '@/shared/ui/password-requirements/PasswordRequirements';
import { useChangePasswordMutation } from '@/entities/user';
import { createNewPasswordSchema } from '@/shared/lib';
import { readWriteFailure } from '@/shared/ui/groo/write-error'

const createFormSchema = (t: (key: string) => string) =>
  z.object({
    current_password: z.string().min(1, t('currentPasswordRequired')),
    new_password: createNewPasswordSchema(t),
    confirm_password: z.string().min(1, t('confirmPasswordRequired')),
  }).refine((data) => data.new_password === data.confirm_password, {
    message: t('passwordMismatch'),
    path: ['confirm_password'],
  })
    // 서버도 현재와 동일한 비밀번호를 거부한다 — 두 값 모두 폼이 갖고 있으니 왕복 전에 거른다.
    .refine((data) => !data.current_password || data.new_password !== data.current_password, {
      message: t('passwordSameAsCurrent'),
      path: ['new_password'],
    });

type PasswordChangeFormValues = z.infer<ReturnType<typeof createFormSchema>>;

interface PasswordChangeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PasswordChangeDialog = ({ open, onOpenChange }: PasswordChangeDialogProps) => {
  const { t } = useTranslation('user');
  const { t: tc } = useTranslation('common');
  const changePasswordMutation = useChangePasswordMutation();
  const snackbar = useSnackbar();
  const formId = useId();
  // 저장 실패는 대화상자가 열린 채 맨 위 Callout — 서버 글 · axios 영어 글은 쓰지 않는다(write-error)
  const [saveError, setSaveError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSaveError(null);
  }

  const form = useForm<PasswordChangeFormValues>({
    resolver: zodResolver(createFormSchema(t)),
    defaultValues: {
      current_password: '',
      new_password: '',
      confirm_password: '',
    },
  });

  // 확인 칸의 "일치합니다" 안내용 — 새 비밀번호가 바뀌어도 따라간다
  const newPassword = useWatch({ control: form.control, name: 'new_password' }) ?? '';

  // 확인 칸 다시 검사 — 오류가 붙은 동안에만(고치는 중엔 따라가고, 입력 중 글자마다 새 오류를 띄우지 않는다 — field.md "제출과 검증")
  const recheckConfirm = () => {
    if (form.getFieldState('confirm_password').error) void form.trigger('confirm_password');
  };

  useEffect(() => {
    if (open) {
      form.reset({
        current_password: '',
        new_password: '',
        confirm_password: '',
      });
    }
  }, [open, form]);

  const onSubmit = (values: PasswordChangeFormValues) => {
    setSaveError(null);
    changePasswordMutation.mutate(
      {
        current_password: values.current_password,
        new_password: values.new_password,
        new_password_confirm: values.confirm_password,
      },
      {
        onSuccess: () => {
          onOpenChange(false);
          snackbar.show({ message: t('passwordChangeSuccess'), tone: 'positive' });
        },
        onError: (error) => {
          const { key } = readWriteFailure(error);
          if (key) setSaveError(tc(key));
        },
      }
    );
  };

  return (
    <ResponsiveDialog open={open} form dirty={form.formState.isDirty} busy={changePasswordMutation.isPending} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent title={t('passwordChange')} description={t('passwordChangeDescription')}>
        {/* 폼은 본문 안에 두고 [저장] 은 form 속성으로 잇는다 — 머리 · 본문 · 바닥이 표면의 바로 아래 형제여야 머리 아래 · 바닥 위
            나누기(본문 위 · 아래 안쪽 4, groo-design#276 · #279)가 걸린다. 본문 · 바닥을 form 으로 감싸면 머리 아래가 나뉘지 않는다 */}
        <ResponsiveDialogBody>
          <form id={formId} onSubmit={form.handleSubmit(onSubmit)} noValidate>
            {saveError && (
              <Callout tone='critical' role='alert' className='mb-x4' data-save-failure>
                {saveError}
              </Callout>
            )}
            <div className='flex flex-col gap-x6 pb-x2'>
              <Controller
                control={form.control}
                name='current_password'
                render={({ field, fieldState }) => (
                  <Field label={t('currentPassword')} required invalid={!!fieldState.error} errorMessage={fieldState.error?.message}>
                    <Input {...field} type='password' placeholder={t('currentPasswordPlaceholder')} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name='new_password'
                render={({ field, fieldState }) => (
                  // 오류는 칸 바로 아래(Field 꼬리), 규칙 목록은 그 아래 — Field 밖에 둔다
                  <div className='flex flex-col gap-x2' data-new-password>
                    <Field label={t('newPassword')} required invalid={!!fieldState.error} errorMessage={fieldState.error?.message}>
                      <Input
                        {...field}
                        type='password'
                        placeholder={t('newPasswordPlaceholder')}
                        onChange={(e) => {
                          field.onChange(e);
                          // 새 비밀번호가 바뀌면 확인 칸의 "일치하지 않습니다" 도 다시 본다
                          recheckConfirm();
                        }}
                      />
                    </Field>
                    <PasswordRequirements password={field.value} />
                  </div>
                )}
              />
              <Controller
                control={form.control}
                name='confirm_password'
                render={({ field, fieldState }) => {
                  const matched = !!field.value && field.value === newPassword;
                  // 미입력 · 불일치 모두 이 칸의 Field 오류 — 칸에 aria-invalid · aria-describedby(오류 글)가 걸리고 테두리가 빨개진다.
                  // 비밀번호 확인은 칸을 떠날 때 알린다(인라인 검증 — field.md "제출과 검증"). 비어 있으면 아직 안 쓴 것이라 제출 때 말한다.
                  // 맞음은 설명 자리에 글로(field.md "맞음을 알릴 때" — 테두리 · 글자를 초록으로 바꾸지 않는다). 값이 있고 일치하면 바로 쓴다 —
                  // 글자마다 띄우지 않는 것은 오류이고, 앞부분만 친 값은 일치하지 않으므로 다 친 순간에만 나타난다. 오류가 있으면 오류가 이 자리를 대신한다(Field)
                  return (
                    <Field
                      label={t('confirmPassword')}
                      required
                      description={matched ? t('password.confirmMatchHint') : undefined}
                      invalid={!!fieldState.error}
                      errorMessage={fieldState.error?.message}
                    >
                      <Input
                        {...field}
                        type='password'
                        placeholder={t('confirmPasswordPlaceholder')}
                        onChange={(e) => {
                          field.onChange(e);
                          recheckConfirm();
                        }}
                        onBlur={() => {
                          field.onBlur();
                          if (form.getValues('confirm_password')) void form.trigger('confirm_password');
                        }}
                      />
                      {/* "일치합니다" 는 상태 알림(WCAG 4.1.3) — Field 가 둔 화면 밖 polite 자리는 오류 글만 싣고 상태 글을 넣을 통로가 없어,
                          같은 꼴(sr-only · aria-live polite)을 여기 둔다(ds 는 이 레포에서 고치지 않는다). 글은 일치하지 않음 → 일치로 바뀌는
                          순간에만 들어간다 — 일치한 채 다시 그려져도 같은 글이라 DOM 이 바뀌지 않아 다시 읽지 않고, 어긋나면 비워 두었다가
                          다시 일치하면 새로 넣어 또 읽힌다. 오류가 설명 자리를 대신하는 동안엔 싣지 않는다 */}
                      <span className='sr-only' aria-live='polite' data-match-status>
                        {matched && !fieldState.error ? t('password.confirmMatchHint') : ''}
                      </span>
                    </Field>
                  );
                }}
              />
            </div>
          </form>
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <ResponsiveDialogCancel>{tc('cancel')}</ResponsiveDialogCancel>
          <Button type='submit' form={formId} loading={changePasswordMutation.isPending}>
            {changePasswordMutation.isPending ? tc('processing') : tc('save')}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
};

export { PasswordChangeDialog };
