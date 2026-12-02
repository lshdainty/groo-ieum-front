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
import { PasswordMatch } from '@/shared/ui/password-requirements/PasswordMatch';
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

  // 확인 입력 일치 표시용 — 입력할 때마다 갱신
  const newPassword = useWatch({ control: form.control, name: 'new_password' }) ?? '';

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
                      <Input {...field} type='password' placeholder={t('newPasswordPlaceholder')} />
                    </Field>
                    <PasswordRequirements password={field.value} />
                  </div>
                )}
              />
              <Controller
                control={form.control}
                name='confirm_password'
                render={({ field, fieldState }) => (
                  // 불일치는 아래 PasswordMatch 가 입력 중에 이미 보여주므로, 여기선 미입력 에러만 남긴다
                  <Field label={t('confirmPassword')} required invalid={!!fieldState.error && !field.value} errorMessage={fieldState.error?.message}>
                    <Input {...field} type='password' placeholder={t('confirmPasswordPlaceholder')} />
                    <PasswordMatch password={newPassword} confirmPassword={field.value} />
                  </Field>
                )}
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
