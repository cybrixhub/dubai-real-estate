/* What each page of the content editor shows. Field: [key, label, kind?] — kind: 'long' | 'list' | [item fields] */
const VL = [['value', 'Figure'], ['label', 'Label']]
export const SCHEMA = [
  {
    id: 'brand',
    label: 'Brand and menu',
    about: 'Name, menu words, search-engine text',
    fields: [['name', 'Name'], ['tagline', 'Line beside the name'], ['navResidences', 'Menu: residences'], ['navWhy', 'Menu: why Dubai'], ['navCta', 'Menu button'], ['metaTitle', 'Browser title'], ['metaDescription', 'Search-engine description', 'long']],
  },
  {
    id: 'hero',
    label: 'Opening screen',
    about: 'Headline, buttons, release card, figures',
    fields: [
      ['eyebrow', 'Small line above the headline'], ['line1', 'Headline, first line'], ['line2', 'Headline, second line (italic)'], ['text', 'Text', 'long'], ['button1', 'First button'], ['button2', 'Second button'],
      ['cardEyebrow', 'Card: small line'], ['cardTitle', 'Card: title'], ['cardText', 'Card: text'], ['cardLeftLabel', 'Card: left label'], ['cardLeftValue', 'Card: left figure'], ['cardRightLabel', 'Card: right label'], ['cardRightValue', 'Card: right figure'],
      ['stats', 'Figures', VL, true],
    ],
  },
  {
    id: 'tour',
    label: 'Opening tour',
    about: 'Cards shown while scrolling into the tower',
    fields: [['eyebrow', 'Small line'], ['title', 'Title'], ['text', 'Text', 'long'], ['facts', 'Facts', VL, true], ['cards', 'Tour cards', [['eyebrow', 'Small line'], ['title', 'Title'], ['text', 'Text', 'long']], true], ['button', 'Button']],
  },
  {
    id: 'intro',
    label: 'Our approach',
    about: 'Statement and two promises',
    fields: [['eyebrow', 'Small line'], ['statement', 'Statement', 'long'], ['points', 'Promises', [['title', 'Title'], ['text', 'Text', 'long']], true]],
  },
  {
    id: 'explorer',
    label: 'Residence explorer',
    about: 'Text beside the 3D tower',
    fields: [['eyebrow', 'Small line'], ['title', 'Title'], ['titleEm', 'Title, italic part'], ['text', 'Text', 'long'], ['facts', 'Facts', VL, true], ['button', 'Button'], ['note', 'Small print', 'long']],
  },
  {
    id: 'why',
    label: 'Why Dubai',
    about: 'Reasons and figures',
    fields: [['eyebrow', 'Small line'], ['title', 'Title'], ['titleEm', 'Title, italic part'], ['text', 'Text', 'long'], ['reasons', 'Reasons', [['prefix', 'Before the figure'], ['value', 'Figure'], ['suffix', 'After the figure'], ['label', 'Title'], ['note', 'Text', 'long']]], ['note', 'Small print', 'long']],
  },
  {
    id: 'plans',
    label: 'Floor plan section',
    about: 'Heading and buttons around the plans',
    fields: [['eyebrow', 'Small line'], ['title', 'Title'], ['titleEm', 'Title, italic part'], ['text', 'Text', 'long'], ['button1', 'Walkthrough button'], ['button2', '3D model button'], ['note', 'Small print', 'long']],
  },
  {
    id: 'contact',
    label: 'Contact and form',
    about: 'Address, phone, email, form choices',
    fields: [
      ['eyebrow', 'Small line'], ['title', 'Title'], ['titleEm', 'Title, italic part'], ['text', 'Text', 'long'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'],
      ['formTitle', 'Form title'], ['formText', 'Form text'], ['interests', 'Choices: “I’m interested in”', 'list'], ['budgets', 'Choices: budget', 'list'], ['button', 'Button'], ['consent', 'Small print', 'long'], ['thanks', 'Message after sending', 'long'],
    ],
  },
  {
    id: 'footer',
    label: 'Footer',
    about: 'Address, hours, copyright',
    fields: [['text', 'Text', 'long'], ['address', 'Address'], ['hours', 'Opening hours'], ['copyright', 'Copyright line'], ['note', 'Small print']],
  },
]
