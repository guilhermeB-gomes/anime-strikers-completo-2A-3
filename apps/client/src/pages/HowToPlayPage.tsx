import { Link } from 'react-router-dom';
import { ANIMES, ATTRIBUTE_KEYS } from '@strikers/shared';

const STEPS = [
  ['1. Monte a sala', 'Crie uma sala (ou jogue contra bots), compartilhe o código e aguarde os treinadores. No lobby todos votam no tamanho da equipe: 5, 7 ou 11 jogadores (empate: o anfitrião decide). O anfitrião inicia a partida.'],
  ['2. Dispute no leilão', 'O orçamento depende do tamanho da equipe: 86 M (5 jogadores), 114 M (7) ou 186 M (11), em Strikers Coins. Salas antigas seguem com 100 M. Os personagens são leiloados um a um: o primeiro lance é o valor inicial e cada novo lance sobe pelo menos 1 M. O cronômetro é de 15 s; um lance nos últimos 3 s soma 5 s. O maior lance vence e o valor é descontado do seu orçamento.'],
  ['3. Guarde moedas', 'Você precisa completar os titulares (goleiro, defesa, meio-campo e ataque). O sistema reserva 1 M por vaga de titular que ainda falta, então nunca fique sem condições de montar o time. Elenco: 5+1, 7+1 ou 11+2 personagens (titulares + reservas); reservas ainda não entram em campo.'],
  ['4. Monte a escalação', 'Escolha uma das formações do seu tamanho (por exemplo 1-2-1, 2-2-2 ou 4-3-3) e posicione seus personagens. Posição principal ou secundária rende 100% do OVR, posição vizinha (defesa↔meio, meio↔ataque) 90% e distante (defesa↔ataque, goleiro na linha) 50%, o que também reduz a sinergia. Só um goleiro joga no gol. Personagens do mesmo universo (ou da mesma turma) geram sinergia de até +8%.'],
  ['5. Campeonato', 'Pontos corridos em turno único: vitória 3 pontos, empate 1, derrota 0. As partidas são simuladas no servidor com atributos, habilidades, formação e sinergia.'],
] as const;

export function HowToPlayPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 pt-4">
      <h1 className="font-display text-3xl font-black">Como jogar</h1>
      {STEPS.map(([title, text]) => (
        <section key={title} className="panel p-5">
          <h2 className="font-display text-lg font-black text-neon">{title}</h2>
          <p className="mt-1 text-mist">{text}</p>
        </section>
      ))}
      <section className="panel p-5">
        <h2 className="font-display text-lg font-black text-neon">Atributos e OVR</h2>
        <p className="mt-1 text-mist">Atributos vão de 1 a 100: {ATTRIBUTE_KEYS.join(', ')}. O OVR depende da posição: atacante usa finalização, velocidade, drible e controle; meio usa passe, controle, drible e visão; defensor usa defesa, físico e velocidade; goleiro usa reflexos, posicionamento e defesa.</p>
      </section>
      <section className="panel p-5">
        <h2 className="font-display text-lg font-black text-neon">Raridades e universos</h2>
        <p className="mt-1 text-mist">Comum, Raro, Épico, Lendário e Mítico mudam o visual da carta, mas não garantem sozinhos um OVR maior. Universos: {ANIMES.map((a) => a.name).join(', ')}.</p>
      </section>
      <div className="text-center">
        <Link to="/" className="btn btn-primary">
          Entendi, vamos jogar
        </Link>
      </div>
    </div>
  );
}
