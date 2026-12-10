-- Initial classroom catalogue. Student submissions have a real account owner.
insert into campuscart.listings(id,seller,name,description,category,condition,campus,course,semester,pickup,price,image) values
('P001','CampusCart','Calculus textbook','A clean copy with pencil notes in the first chapter.','Books','Good','M9','Mathematics',1,'Library entrance',1450,'assets/item-0.webp'),
('P002','CampusCart','Scientific calculator','A working scientific calculator with a protective cover.','Electronics','Like new','Main','Engineering',2,'Student centre',2250,'assets/item-1.webp'),
('P003','CampusCart','White lab coat','Freshly washed cotton lab coat, size medium.','Lab supplies','Good','M9','Science',2,'Lab reception',850,'assets/item-2.webp'),
('P004','CampusCart','Everyday backpack','A padded backpack with a laptop sleeve.','Accessories','Good','North','General',3,'Main gate',1800,'assets/item-3.webp'),
('P005','CampusCart','Computer science textbook','An introductory computing text with practice exercises.','Books','Good','Main','Computing',1,'Library entrance',1200,'assets/item-4.webp'),
('P006','CampusCart','Field notes journal','An unused ruled journal with an elastic closure.','Stationery','New','M9','General',1,'Student centre',320,'assets/item-5.webp')
on conflict(id) do nothing;
