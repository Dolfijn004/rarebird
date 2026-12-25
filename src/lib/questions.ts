import { mulberry32, seededShuffle, seedFromString } from './rng';

/**
 * The question bank. Every question is open (many valid answers), expects a
 * short free-text answer, and has a short validity rule that the AI judge
 * applies so that two players would get the same verdict.
 *
 * The bank is fixed and in the repository, so the daily questions depend only
 * on the date. The AI is used for the crowd and the judging, not for picking
 * the questions.
 */

export const CATEGORIES = [
  'Earth & Nature',
  'Food & Drink',
  'Words & Language',
  'Screens & Stages',
  'Everyday Life',
  'Sport & Games',
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Question {
  id: string;
  category: Category;
  text: string;
  /** Plain-language validity rule shown to the AI judge. */
  rule: string;
}

export interface DailyQuestion extends Question {
  /** Position in today's set, 0-based. */
  position: number;
}

export const QUESTIONS_PER_DAY = 4;

export const QUESTION_BANK: readonly Question[] = [
  // ── Earth & Nature ───────────────────────────────────────────────────────
  { id: 'n01', category: 'Earth & Nature', text: 'Name a country that touches the Mediterranean Sea.', rule: 'Must be a sovereign country with a Mediterranean coastline. Island states such as Malta and Cyprus count.' },
  { id: 'n02', category: 'Earth & Nature', text: 'Name an animal that lives in the desert.', rule: 'Must be a real animal that lives in a desert, on any continent. Fictional animals do not count.' },
  { id: 'n03', category: 'Earth & Nature', text: 'Name a river in Europe.', rule: 'Must be a real named river that runs through at least one European country.' },
  { id: 'n04', category: 'Earth & Nature', text: 'Name a tree that grows in Europe.', rule: 'Must be a real species or common type of tree that grows in Europe.' },
  { id: 'n05', category: 'Earth & Nature', text: 'Name a country in South America.', rule: 'Must be one of the twelve sovereign states of South America.' },
  { id: 'n06', category: 'Earth & Nature', text: 'Name a bird you often see in cities.', rule: 'Must be a real bird species commonly seen in cities anywhere in the world.' },
  { id: 'n07', category: 'Earth & Nature', text: 'Name a sea or an ocean.', rule: 'Must be a named sea, ocean, bay, or gulf. Lakes and rivers do not count.' },
  { id: 'n08', category: 'Earth & Nature', text: 'Name an island country.', rule: 'Must be a sovereign country made up mostly of one or more islands (for example Japan, Cuba, Iceland).' },
  { id: 'n09', category: 'Earth & Nature', text: 'Name a flower.', rule: 'Must be a real flower or flowering plant. Types of flower such as "rose" or "tulip" count.' },
  { id: 'n10', category: 'Earth & Nature', text: 'Name a mountain range.', rule: 'Must be a named mountain range (for example the Alps or the Andes). A single mountain does not count.' },
  { id: 'n11', category: 'Earth & Nature', text: 'Name a country that has a desert.', rule: 'Must be a real country with desert terrain inside its borders.' },
  { id: 'n12', category: 'Earth & Nature', text: 'Name an animal with stripes.', rule: 'Must be a real animal that has stripes.' },
  { id: 'n13', category: 'Earth & Nature', text: 'Name a country that borders Germany.', rule: 'Must be a country that shares a land border with Germany.' },
  { id: 'n14', category: 'Earth & Nature', text: 'Name something you find on a beach.', rule: 'Must be a physical thing naturally found on a beach (for example sand, shells, driftwood, seaweed). Beach animals count.' },
  { id: 'n15', category: 'Earth & Nature', text: 'Name a lake.', rule: 'Must be a named real lake or reservoir. Seas do not count.' },
  { id: 'n16', category: 'Earth & Nature', text: 'Name a fruit that grows on a tree.', rule: 'Must be a real fruit that grows on a tree.' },

  // ── Food & Drink ─────────────────────────────────────────────────────────
  { id: 'f01', category: 'Food & Drink', text: 'Name a topping for pizza.', rule: 'Must be an edible topping commonly put on pizza (for example pepperoni, mushrooms, cheese).' },
  { id: 'f02', category: 'Food & Drink', text: 'Name a spice.', rule: 'Must be a real spice used in cooking (for example cumin, paprika, cinnamon, pepper).' },
  { id: 'f03', category: 'Food & Drink', text: 'Name a food you eat with your hands.', rule: 'Must be a food commonly eaten with the hands, without cutlery.' },
  { id: 'f04', category: 'Food & Drink', text: 'Name a breakfast food.', rule: 'Must be a food commonly eaten for breakfast in some culture.' },
  { id: 'f05', category: 'Food & Drink', text: 'Name a green vegetable.', rule: 'Must be a real vegetable that is green in its usual form (for example broccoli, spinach, peas).' },
  { id: 'f06', category: 'Food & Drink', text: 'Name a drink served hot.', rule: 'Must be a drink normally served hot.' },
  { id: 'f07', category: 'Food & Drink', text: 'Name a cheese.', rule: 'Must be a named real cheese.' },
  { id: 'f08', category: 'Food & Drink', text: 'Name a dish served in a bowl.', rule: 'Must be a real dish normally served in a bowl (for example soup, ramen, cereal, porridge).' },
  { id: 'f09', category: 'Food & Drink', text: 'Name something you put on bread.', rule: 'Must be an edible spread or topping commonly put on bread.' },
  { id: 'f10', category: 'Food & Drink', text: 'Name a food that is usually red.', rule: 'Must be a food that is red in its usual, ripe, or natural form.' },
  { id: 'f11', category: 'Food & Drink', text: 'Name a nut.', rule: 'Must be a real edible nut. Culinary nuts such as peanuts and cashews count.' },
  { id: 'f12', category: 'Food & Drink', text: 'Name a soda flavour.', rule: 'Must be a flavour of soft drink or soda (for example cola, lemon-lime, orange, root beer).' },
  { id: 'f13', category: 'Food & Drink', text: 'Name a dish from Italy.', rule: 'Must be a real Italian dish, not just a single ingredient.' },
  { id: 'f14', category: 'Food & Drink', text: 'Name a food that comes in a can.', rule: 'Must be a food commonly sold in cans.' },
  { id: 'f15', category: 'Food & Drink', text: 'Name a dessert.', rule: 'Must be a named real dessert or sweet dish served at the end of a meal.' },
  { id: 'f16', category: 'Food & Drink', text: 'Name a sauce.', rule: 'Must be a named real sauce or condiment.' },

  // ── Words & Language ─────────────────────────────────────────────────────
  { id: 'w01', category: 'Words & Language', text: "Name a word that rhymes with 'cat'.", rule: "Must be an English word other than 'cat' that rhymes with 'cat'. Proper nouns do not count." },
  { id: 'w02', category: 'Words & Language', text: "Name a word that starts with 'sun'.", rule: "Must be an English word that begins with the letters 'sun' (for example sunny, sunset, sunflower)." },
  { id: 'w03', category: 'Words & Language', text: "Name a synonym for 'happy'.", rule: "Must be an English word or phrase that means 'happy'. Opposites do not count." },
  { id: 'w04', category: 'Words & Language', text: 'Name a palindrome.', rule: 'Must be a real word or name of at least three letters that reads the same forwards and backwards (for example level, radar, Anna).' },
  { id: 'w05', category: 'Words & Language', text: 'Name a language spoken in Europe.', rule: 'Must be a real language spoken by people in Europe.' },
  { id: 'w06', category: 'Words & Language', text: 'Name an English word with a double letter.', rule: "Must be a real English word with two identical letters next to each other (for example 'book', 'letter')." },
  { id: 'w07', category: 'Words & Language', text: 'Name a word with three syllables.', rule: 'Must be an English word that has exactly three syllables in normal speech.' },
  { id: 'w08', category: 'Words & Language', text: "Name a word that ends in '-tion'.", rule: "Must be a real English word that ends in the letters 'tion'." },
  { id: 'w09', category: 'Words & Language', text: 'Name a shape.', rule: 'Must be a named geometric shape or a shape you can draw (for example circle, triangle, star).' },
  { id: 'w10', category: 'Words & Language', text: "Name a word that starts with 'qu'.", rule: "Must be a real English word that begins with the letters 'qu'." },
  { id: 'w11', category: 'Words & Language', text: 'Name an animal with two legs.', rule: 'Must be a real animal that normally stands or walks on two legs. Birds count.' },
  { id: 'w12', category: 'Words & Language', text: 'Name a word that describes a sound.', rule: "Must be an English word that describes or imitates a sound (for example 'bang', 'whisper', 'hum')." },
  { id: 'w13', category: 'Words & Language', text: 'Name a word a pirate might say.', rule: "Must be a word or short phrase linked to pirates (for example 'arr', 'ahoy', 'treasure', 'matey')." },
  { id: 'w14', category: 'Words & Language', text: 'Name a word that is also a colour.', rule: "Must be a colour word or a word commonly used as a colour (for example orange, rose, olive, lime)." },
  { id: 'w15', category: 'Words & Language', text: 'Name a word with a silent letter.', rule: "Must be a real English word with at least one letter that is not pronounced (for example 'knight', 'island', 'comb')." },
  { id: 'w16', category: 'Words & Language', text: "Name a word that means 'very big'.", rule: "Must be an English word or phrase that means very big (for example huge, enormous, gigantic)." },

  // ── Screens & Stages ─────────────────────────────────────────────────────
  { id: 's01', category: 'Screens & Stages', text: 'Name a film with a superhero in it.', rule: 'Must be a real released film that features a superhero.' },
  { id: 's02', category: 'Screens & Stages', text: 'Name a song by The Beatles.', rule: 'Must be a real song released by The Beatles.' },
  { id: 's03', category: 'Screens & Stages', text: 'Name a TV show about cooking.', rule: 'Must be a real TV show centred on cooking or food.' },
  { id: 's04', category: 'Screens & Stages', text: 'Name a fictional detective.', rule: 'Must be a well-known fictional detective from books, film, TV, or games.' },
  { id: 's05', category: 'Screens & Stages', text: 'Name a film that has a sequel.', rule: 'Must be a real released film with at least one official sequel.' },
  { id: 's06', category: 'Screens & Stages', text: 'Name a musical instrument you blow into.', rule: 'Must be a real wind instrument that is played by blowing air into it.' },
  { id: 's07', category: 'Screens & Stages', text: 'Name a book with a colour in its title.', rule: 'Must be a real published book whose title contains a colour word.' },
  { id: 's08', category: 'Screens & Stages', text: 'Name a Disney animated film.', rule: 'Must be a real animated film from Disney or Pixar.' },
  { id: 's09', category: 'Screens & Stages', text: 'Name a dance.', rule: 'Must be a real named dance or dance style (for example tango, waltz, salsa).' },
  { id: 's10', category: 'Screens & Stages', text: 'Name a film set in space.', rule: 'Must be a real film whose story happens mainly in space or on another planet.' },
  { id: 's11', category: 'Screens & Stages', text: 'Name a music genre.', rule: 'Must be a named music genre (for example jazz, rock, hip-hop, classical).' },
  { id: 's12', category: 'Screens & Stages', text: 'Name a band from the United Kingdom.', rule: 'Must be a real band or music group formed in the United Kingdom.' },
  { id: 's13', category: 'Screens & Stages', text: 'Name a cartoon character who is an animal.', rule: 'Must be a well-known cartoon or animated character that is an animal.' },
  { id: 's14', category: 'Screens & Stages', text: "Name a TV show with 'the' in its title.", rule: "Must be a real TV show whose title contains the word 'The' (any position, any language as long as the English title has 'The')." },
  { id: 's15', category: 'Screens & Stages', text: 'Name a song by Queen.', rule: 'Must be a real song released by the band Queen.' },
  { id: 's16', category: 'Screens & Stages', text: 'Name a film with a number in its title.', rule: "Must be a real released film whose title contains a number or a number word (for example '300', 'Seven', 'Apollo 13')." },

  // ── Everyday Life ────────────────────────────────────────────────────────
  { id: 'e01', category: 'Everyday Life', text: 'Name something you keep in a kitchen drawer.', rule: 'Must be a common household object kept in a kitchen drawer.' },
  { id: 'e02', category: 'Everyday Life', text: 'Name something you wear on your feet.', rule: 'Must be a real item worn on the feet.' },
  { id: 'e03', category: 'Everyday Life', text: 'Name a thing you can open.', rule: 'Must be a real object that has something you can open (for example a door, a jar, a book).' },
  { id: 'e04', category: 'Everyday Life', text: 'Name something you do first thing in the morning.', rule: 'Must be a common morning activity or routine.' },
  { id: 'e05', category: 'Everyday Life', text: 'Name an item of stationery.', rule: 'Must be a real item of stationery or office supply.' },
  { id: 'e06', category: 'Everyday Life', text: 'Name a thing that has wheels.', rule: 'Must be a real object or vehicle that has wheels.' },
  { id: 'e07', category: 'Everyday Life', text: 'Name a colour of a traffic light.', rule: 'Must be a colour shown on a traffic light: red, amber or yellow, or green.' },
  { id: 'e08', category: 'Everyday Life', text: 'Name something you find in a bathroom.', rule: 'Must be a real object or fixture commonly found in a bathroom.' },
  { id: 'e09', category: 'Everyday Life', text: 'Name a room in a house.', rule: 'Must be a named room or area of a home.' },
  { id: 'e10', category: 'Everyday Life', text: 'Name something you plug in.', rule: 'Must be a real electrical device that plugs into a wall outlet.' },
  { id: 'e11', category: 'Everyday Life', text: 'Name an item you take to the beach.', rule: 'Must be something people commonly bring to the beach (for example towel, sunscreen, umbrella).' },
  { id: 'e12', category: 'Everyday Life', text: 'Name a tool you keep in a toolbox.', rule: 'Must be a real tool or hardware item kept in a toolbox.' },
  { id: 'e13', category: 'Everyday Life', text: 'Name a thing that is round.', rule: 'Must be a real object or shape that is round.' },
  { id: 'e14', category: 'Everyday Life', text: 'Name something you use to clean a house.', rule: 'Must be a real cleaning tool or product used to clean a home.' },
  { id: 'e15', category: 'Everyday Life', text: 'Name an item you bring on a plane.', rule: 'Must be a common item that passengers bring on a plane.' },
  { id: 'e16', category: 'Everyday Life', text: 'Name a piece of furniture.', rule: 'Must be a named piece of furniture.' },

  // ── Sport & Games ────────────────────────────────────────────────────────
  { id: 'g01', category: 'Sport & Games', text: 'Name a sport played with a ball.', rule: 'Must be a real sport played with a ball.' },
  { id: 'g02', category: 'Sport & Games', text: 'Name an Olympic sport.', rule: 'Must be a sport in the Summer or Winter Olympic programme.' },
  { id: 'g03', category: 'Sport & Games', text: 'Name a board game.', rule: 'Must be a real board game.' },
  { id: 'g04', category: 'Sport & Games', text: 'Name a card game.', rule: 'Must be a real card game.' },
  { id: 'g05', category: 'Sport & Games', text: 'Name a sport played on ice.', rule: 'Must be a real sport played on ice.' },
  { id: 'g06', category: 'Sport & Games', text: 'Name a position in football (soccer).', rule: 'Must be a recognised player position in association football (for example goalkeeper, defender, striker, winger).' },
  { id: 'g07', category: 'Sport & Games', text: 'Name a sport you play with a racket.', rule: 'Must be a real sport played with a racket. Bat-and-ball games such as cricket do not count.' },
  { id: 'g08', category: 'Sport & Games', text: 'Name a team sport that uses a net.', rule: 'Must be a real team sport in which a net is part of play: players send a ball over the net to the other side (for example volleyball, badminton, tennis doubles, sepak takraw) or score through or into a net (for example basketball, ice hockey, water polo, lacrosse).' },
  { id: 'g09', category: 'Sport & Games', text: 'Name a game you play in the water.', rule: 'Must be a real game or sport played in a swimming pool, lake, or sea.' },
  { id: 'g10', category: 'Sport & Games', text: 'Name something you can win in a competition.', rule: 'Must be a real prize, award, or result you can win (for example medal, trophy, gold, title, cup).' },
  { id: 'g11', category: 'Sport & Games', text: 'Name a sport with a horse.', rule: 'Must be a real sport or competition that involves horses.' },
  { id: 'g12', category: 'Sport & Games', text: 'Name a piece of chess equipment.', rule: 'Must be a real item used in chess (for example king, queen, pawn, rook, board, clock).' },
  { id: 'g13', category: 'Sport & Games', text: 'Name a sport you can play alone.', rule: 'Must be a real sport or athletic activity that one person can do alone.' },
  { id: 'g14', category: 'Sport & Games', text: 'Name a football club.', rule: 'Must be a real association football club, in any country.' },
  { id: 'g15', category: 'Sport & Games', text: 'Name a game played with dice.', rule: 'Must be a real game that uses dice.' },
  { id: 'g16', category: 'Sport & Games', text: 'Name a sport played on snow.', rule: 'Must be a real sport played on snow.' },
];

/**
 * Picks the daily set: four questions from four different categories.
 * The result depends only on the date key, so every player gets the same set.
 */
export function pickDailyQuestions(dateKey: string): DailyQuestion[] {
  const rng = mulberry32(seedFromString(`rarebird:questions:${dateKey}`));
  const categories = seededShuffle(CATEGORIES, rng).slice(0, QUESTIONS_PER_DAY);
  return categories.map((category, position) => {
    const pool = QUESTION_BANK.filter((q) => q.category === category);
    const [picked] = seededShuffle(pool, rng);
    return { ...picked, position };
  });
}
