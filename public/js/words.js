// Secret words: "real" goes to the Signals; imposters only see "category".
// AIRPORT is left out on purpose: the how-to-play slides use it as the example.
// aliases = other spellings/synonyms of the REAL word accepted for the reverse-guess bonus.
(function (root) {
  const PAIRS = [
    { category: 'Cozy Things', real: 'FIREPLACE', aliases: ['hearth'] },
    { category: 'Breakfast', real: 'PANCAKE', aliases: ['flapjack', 'hotcake'] },
    { category: 'Drinks', real: 'COFFEE', aliases: ['espresso'] },
    { category: 'Rainy Day Gear', real: 'UMBRELLA', aliases: ['brolly'] },
    { category: 'Tech', real: 'EARBUDS', aliases: ['earphones', 'airpods'] },
    { category: 'Communication', real: 'EMAIL', aliases: ['e-mail'] },
    { category: 'Vacation', real: 'HOTEL', aliases: ['inn'] },
    { category: 'Gifts', real: 'GIFT WRAP', aliases: ['wrapping paper', 'giftwrap'] },
    { category: 'Food', real: 'SUSHI', aliases: [] },
    { category: 'Holiday Decor', real: 'CHRISTMAS TREE', aliases: ['xmas tree'] },
    { category: 'Winter Fun', real: 'SNOWMAN', aliases: [] },
    { category: 'Holiday Characters', real: 'SANTA CLAUS', aliases: ['santa', 'father christmas'] },
    { category: 'Holiday Drinks', real: 'HOT CHOCOLATE', aliases: ['hot cocoa', 'cocoa'] },
    { category: 'Holiday Treats', real: 'CANDY CANE', aliases: [] },
    { category: 'Night Out', real: 'KARAOKE', aliases: [] },
    { category: 'Places', real: 'CINEMA', aliases: ['movie theater', 'movie theatre'] },
    { category: 'Food', real: 'PIZZA', aliases: [] },
    { category: 'Appointments', real: 'DENTIST', aliases: [] },
    { category: 'Getting Around', real: 'BICYCLE', aliases: ['bike'] },
    { category: 'Places', real: 'LIBRARY', aliases: [] },
    { category: 'Instruments', real: 'GUITAR', aliases: [] },
    { category: 'Instruments', real: 'PIANO', aliases: [] },
    { category: 'Gadgets', real: 'TELESCOPE', aliases: [] },
    { category: 'Events', real: 'WEDDING', aliases: [] },
    { category: 'Places', real: 'OFFICE', aliases: ['workplace'] },
    { category: 'Tech', real: 'LAPTOP', aliases: ['notebook'] },
    { category: 'Buildings', real: 'ELEVATOR', aliases: ['lift'] },
    { category: 'Monsters', real: 'VAMPIRE', aliases: [] },
    { category: 'Cold Animals', real: 'PENGUIN', aliases: [] },
    { category: 'Celebrations', real: 'FIREWORKS', aliases: ['firework'] },
    { category: 'Summer Spots', real: 'BEACH', aliases: [] },
    { category: 'Travel', real: 'PASSPORT', aliases: [] },
    { category: 'Bathroom', real: 'TOOTHBRUSH', aliases: [] },
    { category: 'Kitchen', real: 'MICROWAVE', aliases: [] },
    { category: 'Cozy Clothes', real: 'PAJAMAS', aliases: ['pyjamas', 'pjs'] },
    { category: 'Holiday Plants', real: 'MISTLETOE', aliases: [] },
    { category: 'Winter Sports', real: 'ICE SKATING', aliases: ['skating'] },
    { category: 'Holiday Food', real: 'ROAST TURKEY', aliases: ['turkey'] },
    { category: 'Party Games', real: 'CHARADES', aliases: [] },
  ];
  if (typeof module === 'object' && module.exports) module.exports = PAIRS;
  else root.SN_PAIRS = PAIRS;
})(typeof self !== 'undefined' ? self : this);
