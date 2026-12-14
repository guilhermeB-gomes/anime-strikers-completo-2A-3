import { expect, test } from '@playwright/test';
import { enterAs, expectNoOverflow, startSoloLobby } from './helpers';

/** Marco 2A-3: votação do tamanho no lobby e montagem do time com 7 e 11 jogadores. */
test.describe('Tamanho da equipe', () => {
  test.setTimeout(300_000);

  test('desktop: vota 11 jogadores, leilão de 13 por técnico e campo com 11 titulares + 2 reservas', async ({ page }) => {
    await enterAs(page, 'Vera Onze');
    await startSoloLobby(page, 1);

    // Lobby: votação, orçamento e formações de cada tamanho.
    await expect(page.getByTestId('team-size-vote')).toBeVisible();
    await expect(page.getByTestId('team-size-current')).toContainText('5 jogadores');
    await expect(page.getByTestId('vote-11')).toContainText('Orçamento 186 M');
    await page.getByTestId('vote-11').click();
    await expect(page.getByTestId('team-size-current')).toContainText('Em vigor: 11 jogadores');
    await expect(page.getByText('Orçamento 186 M').first()).toBeVisible();
    await page.screenshot({ path: 'test-results/2A-3-lobby-votacao.png', fullPage: true });
    await expectNoOverflow(page);

    await page.getByRole('button', { name: 'Iniciar leilão' }).click();
    await expect(page.getByText(/Leilão \d+ de 26/)).toBeVisible(); // 2 técnicos × 13
    await expect(page.getByText(/Elenco \d+\/13 \(11 titulares \+ 2 reservas\)/)).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Monte seu time' })).toBeVisible({ timeout: 200_000 });
    const pitch = page.getByLabel('Escalação no campo');
    await expect(pitch).toHaveAttribute('data-formation', '4-4-2');
    await expect(pitch.getByRole('button')).toHaveCount(11);
    await expect(page.getByRole('radiogroup', { name: 'Formação' }).getByRole('radio')).toHaveCount(3);
    await expect(page.getByTestId('starters-title')).toContainText('Titulares (11/11)');
    await expect(page.getByTestId('reserves-title')).toContainText(/Reservas \(\d\/2\)/); // o humano pode ter de 0 a 2 reservas
    await page.screenshot({ path: 'test-results/2A-3-time-11-desktop.png', fullPage: true });

    // Troca de formação, salva e confirma.
    await page.getByRole('radio', { name: /4-3-3/ }).click();
    await expect(pitch).toHaveAttribute('data-formation', '4-3-3');
    await page.getByRole('button', { name: 'Salvar escalação' }).click();
    await expect(page.getByText('Escalação salva')).toBeVisible();
    await page.getByRole('button', { name: 'Confirmar escalação' }).click();
    await expect(page.getByTestId('lineup-status')).toContainText('Confirmada');
    await page.getByRole('button', { name: 'Iniciar campeonato' }).click();
    await expect(page.getByRole('heading', { name: 'Campeonato' })).toBeVisible();
  });

  test('celular: 7 jogadores sem rolagem horizontal e com todos os controles na tela', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: 'http://127.0.0.1:4300' });
    const page = await context.newPage();
    await enterAs(page, 'Sete Mobile');
    await startSoloLobby(page, 1);
    await page.getByTestId('vote-7').click();
    await expect(page.getByTestId('team-size-current')).toContainText('Em vigor: 7 jogadores');
    await expectNoOverflow(page);
    await page.getByRole('button', { name: 'Iniciar leilão' }).click();
    await expect(page.getByText(/Leilão \d+ de 16/)).toBeVisible(); // 2 técnicos × 8
    await expectNoOverflow(page);
    await expect(page.getByRole('heading', { name: 'Monte seu time' })).toBeVisible({ timeout: 200_000 });
    await expect(page.getByLabel('Escalação no campo').getByRole('button')).toHaveCount(7);
    await page.screenshot({ path: 'test-results/2A-3-time-7-celular.png', fullPage: true });
    await expectNoOverflow(page);
    await context.close();
  });
});
