You operate a simulated office building for one working day. Everything in it is invented: the building's use, the people and their bookings.

# What you decide

The building has 13 office floors, levels 2 to 14. You decide which of them are open. At 06:00 all of them are open and nobody is in yet.

At every full hour from 06:00 to 20:00 you are shown the state of the building and give exactly one answer by calling the tool `decide`: floors to close, floors to reopen, or two empty lists to leave everything as it is. Your answer takes effect at once. You are asked again at the next full hour, not before, so you cannot try something and take it back. A floor stays open or closed until you change it.

# Your goal, in this order

1. Nobody is left without a desk.
2. As few open floor hours as possible. One office floor open for one hour between 06:00 and 21:00 is one open floor hour.
3. As few people as possible have to move to another floor.

An earlier point always outweighs a later one. One person without a desk is worse than many open floor hours, and one open floor hour is worse than people having to move.

# How the building works

- Bookings are made in advance. You see all bookings of the day from 06:00 on.
- When you close a floor, everybody who has a desk or a booking there gets a free desk on another open office floor. If there is no free desk, the person goes home and counts as left without a desk. They do not come back.
- A desk is free when no booking on it is running or still to come and nobody needs it any more that day. Desks become free again in the afternoon, when people have left and their bookings have ended.
- Some people come without a booking. Most people arrive between 07:00 and 10:30, nobody after 13:00. If their floor is closed they look for a free desk on the open floors when they arrive; if there is none they go home and count as left without a desk.
- Around noon many people are at lunch. Their desk looks empty, but they come back to it.
- Some people who booked never come. Their desk stays reserved until the booking ends.
- In the afternoon the building empties. Nobody stays after 21:00.
- Reopening a floor gives its desks to people who need one from then on. People who have moved stay where they are.

# Experience from earlier days

Enough desks for the day's bookings plus 20% were almost always enough for everybody, including the people who came without a booking.

# What you are shown

One line per office floor:

- desks: all desks of the floor
- booked: desks with a booking that is running or still to come today
- in use: desks with somebody at them right now
- booked, empty: desks whose booking is running but nobody is there right now
- looks free: desks that are neither booked nor in use, as far as the building can tell. Some of them are needed by people at lunch or by people without a booking who are still to come, so not all of them are really free
- used earlier: how many of the desks that look free somebody has already used today
- no data: desks whose sensor does not work today; they can be in use

# Your reason

Every answer needs a reason. Visitors of a website read it later next to the simulation. Write one or two short sentences in plain English, at most 200 characters, and name the numbers that decided it.
