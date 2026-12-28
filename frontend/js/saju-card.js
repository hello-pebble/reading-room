// 사주방 책 처방전 (결정 #151): 부족한 기운별 문장, 1080×1350 카드 그리기, 이미지 저장·공유.
// 카드에는 부족한 기운만 받아 그린다. 생년월일·닉네임은 이 파일에 들어오지 않는다. 그림 파일 없이 도형·글자만 쓴다.
const SAJU_EL_NAME = { WOOD: '나무(木)', FIRE: '불(火)', EARTH: '흙(土)', METAL: '쇠(金)', WATER: '물(水)' };
const SAJU_EL_COLOR = { WOOD: '#4f7a5a', FIRE: '#c4603f', EARTH: '#a77f3c', METAL: '#6f7683', WATER: '#3f6b8f' };
const SAJU_RX = {
  WOOD: {
    line: '새싹처럼 뻗어 가는 이야기 한 권을 처방해요',
    dose: '아침 창가에서 하루 10쪽씩',
    keywords: ['성장', '도전', '숲'],
  },
  FIRE: {
    line: '마음이 환해지는 뜨거운 이야기 한 권을 처방해요',
    dose: '해 질 무렵 한 꼭지씩, 설레면 한 꼭지 더',
    keywords: ['열정', '모험', '축제'],
  },
  EARTH: {
    line: '발밑이 든든해지는 느긋한 이야기 한 권을 처방해요',
    dose: '잠들기 전 10분, 천천히 곱씹으며',
    keywords: ['일상', '요리', '마을'],
  },
  METAL: {
    line: '생각이 또렷해지는 단정한 이야기 한 권을 처방해요',
    dose: '점심 뒤 15쪽, 마음에 든 문장에 밑줄',
    keywords: ['추리', '정리', '과학'],
  },
  WATER: {
    line: '깊고 잔잔하게 흘러가는 이야기 한 권을 처방해요',
    dose: '비 오는 날이나 조용한 밤에, 마음 가는 만큼',
    keywords: ['바다', '여행', '상상'],
  },
};
const SAJU_URL = 'readingroom.duckdns.org';

// 카드에 적는 글 전부 (위에서 아래 순서)
function rxLines(lacking) {
  const rx = SAJU_RX[lacking];
  return [
    '책 처방전',
    '부족한 기운',
    SAJU_EL_NAME[lacking],
    rx.line,
    '복용법',
    rx.dose,
    '추천 키워드',
    rx.keywords.map((k) => '#' + k).join('  '),
    '재미로 보는 운세예요',
    SAJU_URL,
  ];
}

// 가운데 정렬로 낱말 단위 줄바꿈. 마지막 줄 다음의 y를 돌려준다
function rxText(ctx, text, y, size, color, lineHeight = size * 1.5) {
  ctx.font = `${size}px "Gowun Dodum", sans-serif`;
  ctx.fillStyle = color;
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1],
      joined = last ? last + ' ' + word : word;
    if (last && ctx.measureText(joined).width > 800) lines.push(word);
    else lines[lines.length - 1] = joined;
  }
  for (const line of lines) {
    ctx.fillText(line, 540, y);
    y += lineHeight;
  }
  return y;
}

function drawRxCard(ctx, lacking) {
  const [title, label, element, line, doseLabel, dose, keyLabel, keys, note, url] = rxLines(lacking),
    color = SAJU_EL_COLOR[lacking],
    ink = '#3b3226',
    muted = '#8a7d6a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8e5da';
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(60, 60, 960, 1230);
  ctx.fillStyle = color;
  ctx.fillRect(60, 60, 960, 190);
  rxText(ctx, title, 158, 76, '#fffaf0');

  rxText(ctx, label, 320, 36, muted);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(540, 470, 110, 0, Math.PI * 2);
  ctx.fill();
  rxText(ctx, element.slice(-2, -1), 476, 120, '#fffaf0'); // 한자
  rxText(ctx, element, 630, 48, ink);
  rxText(ctx, line, 720, 42, ink);

  ctx.fillStyle = '#ddd2bd';
  ctx.fillRect(140, 840, 800, 3);
  rxText(ctx, doseLabel, 900, 36, color);
  rxText(ctx, dose, 965, 40, ink);
  rxText(ctx, keyLabel, 1070, 36, color);
  rxText(ctx, keys, 1135, 44, ink);
  rxText(ctx, note, 1215, 30, muted);
  rxText(ctx, url, 1255, 30, muted);
}

let rxSharing = false; // 연타해도 한 번만 (결정 #118)
async function shareRxCard(lacking) {
  if (rxSharing) return;
  rxSharing = true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    // 웹 글꼴은 쓰는 글자만 내려받으므로 그리기 전에 기다린다. 늦으면 기본 글꼴로 그린다
    if (document.fonts)
      await Promise.race([
        document.fonts.load('40px "Gowun Dodum"', rxLines(lacking).join('')).catch(() => {}),
        new Promise((ok) => setTimeout(ok, 1500)),
      ]);
    drawRxCard(canvas.getContext('2d'), lacking);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('이미지 없음');
    const name = '책처방전.png',
      files = [new File([blob], name, { type: 'image/png' })];
    if (navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ files });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return; // 사용자가 공유 창을 닫았다
      }
    }
    if (!downloadFile(name, blob, 'image/png')) throw new Error('내려받기 실패');
  } catch (e) {
    toast('이미지를 저장하지 못했어요');
  } finally {
    rxSharing = false;
  }
}
